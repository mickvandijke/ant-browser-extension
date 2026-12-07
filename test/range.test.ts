import { describe, expect, it } from "vitest";
import { parseRange } from "../src/shared/range.js";

describe("parseRange", () => {
  it("serves the whole file without a header", () => {
    expect(parseRange(null, 100)).toEqual({ start: 0, end: 99, partial: false });
  });

  it("resolves open, closed, and suffix ranges", () => {
    expect(parseRange("bytes=10-", 100)).toEqual({ start: 10, end: 99, partial: true });
    expect(parseRange("bytes=10-19", 100)).toEqual({ start: 10, end: 19, partial: true });
    expect(parseRange("bytes=90-500", 100)).toEqual({ start: 90, end: 99, partial: true });
    expect(parseRange("bytes=-30", 100)).toEqual({ start: 70, end: 99, partial: true });
    expect(parseRange("bytes=-300", 100)).toEqual({ start: 0, end: 99, partial: true });
  });

  it("rejects unsatisfiable and unsupported ranges", () => {
    expect(parseRange("bytes=100-", 100)).toBeUndefined();
    expect(parseRange("bytes=20-10", 100)).toBeUndefined();
    expect(parseRange("bytes=-0", 100)).toBeUndefined();
    expect(parseRange("bytes=0-1,5-6", 100)).toBeUndefined();
    expect(parseRange("items=0-1", 100)).toBeUndefined();
  });

  it("handles empty files", () => {
    expect(parseRange(null, 0)).toEqual({ start: 0, end: -1, partial: false });
    expect(parseRange("bytes=0-", 0)).toBeUndefined();
  });
});
