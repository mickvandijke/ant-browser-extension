import { describe, expect, it } from "vitest";
import { ReadScheduler } from "../src/offscreen/scheduler.js";

/** Let queued continuations run: a read starts a turn after it is given a slot. */
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("ReadScheduler", () => {
  const LARGE = 100;

  function harness(maxActive: number) {
    const scheduler = new ReadScheduler(maxActive, LARGE);
    const started: string[] = [];
    const finishers = new Map<string, () => void>();
    const read = (name: string, fileSize: number) =>
      scheduler.run(fileSize, () => {
        started.push(name);
        return new Promise<void>((resolve) => finishers.set(name, resolve));
      });
    const finish = async (name: string) => {
      finishers.get(name)!();
      await tick();
    };
    return { scheduler, started, read, finish };
  }

  it("lets a large file use every slot when it is alone", async () => {
    const { started, read } = harness(3);
    for (let index = 0; index < 4; index += 1) void read(`video${index}`, 1000);
    await tick();
    expect(started).toEqual(["video0", "video1", "video2"]);
  });

  it("starts smaller files first and keeps a large file to one read while they wait", async () => {
    const { started, read, finish } = harness(2);
    void read("video0", 1000);
    void read("video1", 1000);
    void read("image0", 10);
    void read("image1", 10);
    void read("audio0", 50);
    await tick();
    // The video took both slots before anything else arrived.
    expect(started).toEqual(["video0", "video1"]);
    await finish("video0");
    expect(started.at(-1)).toBe("image0");
    await finish("video1");
    expect(started.at(-1)).toBe("image1");
    await finish("image0");
    expect(started.at(-1)).toBe("audio0");
    await finish("image1");
    // Smaller work is still running, so the video gets only one slot.
    const videoReads = () => started.filter((name) => name.startsWith("video")).length;
    void read("video2", 1000);
    void read("video3", 1000);
    await tick();
    expect(videoReads()).toBe(3);
    await finish("audio0");
    expect(videoReads()).toBe(4);
  });
});
