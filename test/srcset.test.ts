import { describe, expect, it } from "vitest";
import { rewriteSrcset, srcsetLinks } from "../src/content/srcset.js";

describe("srcset", () => {
  const srcset = "ant://aaa 1x, https://example.com/b.png 2x,ant://ccc 640w";

  it("finds the ant:// candidates", () => {
    expect(srcsetLinks(srcset)).toEqual(["ant://aaa", "ant://ccc"]);
    expect(srcsetLinks("https://example.com/a.png")).toEqual([]);
  });

  it("replaces URLs and keeps descriptors", () => {
    const replacements = new Map([
      ["ant://aaa", "blob:x/1"],
      ["ant://ccc", "blob:x/2"],
    ]);
    expect(rewriteSrcset(srcset, replacements)).toBe("blob:x/1 1x, https://example.com/b.png 2x, blob:x/2 640w");
  });
});
