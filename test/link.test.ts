import { describe, expect, it } from "vitest";
import {
  formatSource,
  isAntLink,
  parseSource,
  parseStreamUrl,
  parseViewerHash,
  rawDataMapBytes,
  sourceKey,
  streamPath,
  viewerPath,
} from "../src/shared/link.js";

const ADDRESS = "134e4537ad1b2e29f0dc48f8e025a560989e91055ebf1c66bca2208ca8bba889";
const MANIFEST = "ant://manifest/wUFOVAGCpG5hbWWkZGVtb6dlbnRyaWVzkoKkcGF0aKViLnBuZ6Zzb3VyY2WBplB1YmxpY4GnYWRkcmVzc8Qg-OAl_x";
const ORIGIN = "chrome-extension://abcdefghijklmnopabcdefghijklmnop";

describe("parseSource", () => {
  it("accepts ant:// links in any case and bare addresses", () => {
    expect(parseSource(`ant://${ADDRESS}`)).toEqual({ link: `ant://${ADDRESS}` });
    expect(parseSource(`  ANT://${ADDRESS}  `)).toEqual({ link: `ant://${ADDRESS}` });
    expect(parseSource(ADDRESS)).toEqual({ link: `ant://${ADDRESS}` });
    expect(parseSource(MANIFEST.slice("ant://".length))).toEqual({ link: MANIFEST });
  });

  it("decodes links carried percent-encoded in another URL", () => {
    expect(parseSource(`ant%3A%2F%2F${ADDRESS}`)).toEqual({ link: `ant://${ADDRESS}` });
    expect(parseSource(MANIFEST.replace("manifest/", "manifest%2F"))).toEqual({ link: MANIFEST });
  });

  it("drops a trailing slash and reads a fragment as the manifest entry", () => {
    expect(parseSource(`ant://${ADDRESS}/`)).toEqual({ link: `ant://${ADDRESS}` });
    expect(parseSource(`${MANIFEST}#photos/a%20cat.jpg`)).toEqual({ link: MANIFEST, entry: "photos/a cat.jpg" });
  });

  it("rejects other text", () => {
    expect(parseSource("https://example.com")).toBeUndefined();
    expect(parseSource("cats")).toBeUndefined();
    expect(parseSource("ant://")).toBeUndefined();
    expect(parseSource("ant://abc def")).toBeUndefined();
  });

  it("recognises links by scheme only", () => {
    expect(isAntLink(" ant://x")).toBe(true);
    expect(isAntLink("https://ant.example")).toBe(false);
  });
});

describe("raw DataMap links", () => {
  it("decodes hex longer than an address", () => {
    expect(rawDataMapBytes(`ant://${"ab".repeat(40)}`)).toEqual(new Uint8Array(40).fill(0xab));
  });

  it("leaves addresses, odd lengths, and manifests to the core", () => {
    expect(rawDataMapBytes(`ant://${ADDRESS}`)).toBeUndefined();
    expect(rawDataMapBytes(`ant://${"a".repeat(81)}`)).toBeUndefined();
    expect(rawDataMapBytes(MANIFEST)).toBeUndefined();
  });
});

describe("stream and viewer URLs", () => {
  it("round-trips a source through its stream URL", () => {
    const source = { link: MANIFEST, entry: "videos/clip one.mp4" };
    const url = new URL(streamPath(source, { download: true }), ORIGIN);
    expect(url.pathname.startsWith("/ant/")).toBe(true);
    expect(parseStreamUrl(url)).toEqual({ source, download: true });
    expect(parseStreamUrl(new URL(streamPath({ link: `ant://${ADDRESS}` }), ORIGIN))).toEqual({
      source: { link: `ant://${ADDRESS}` },
      download: false,
    });
  });

  it("ignores other extension paths", () => {
    expect(parseStreamUrl(new URL("/viewer.html", ORIGIN))).toBeUndefined();
  });

  it("round-trips a source through the viewer fragment", () => {
    const source = { link: MANIFEST, entry: "b.png" };
    const url = new URL(viewerPath(source), ORIGIN);
    expect(parseViewerHash(url.hash)).toEqual(source);
    expect(parseViewerHash("")).toBeUndefined();
  });

  it("reads the viewer fragment a search redirect produces", () => {
    expect(parseViewerHash(`#ant://${MANIFEST.slice(6).replace("/", "%2F")}`)).toEqual({ link: MANIFEST });
  });

  it("formats and keys sources by entry", () => {
    expect(formatSource({ link: MANIFEST, entry: "a b.txt" })).toBe(`${MANIFEST}#a%20b.txt`);
    expect(sourceKey({ link: MANIFEST })).not.toBe(sourceKey({ link: MANIFEST, entry: "a" }));
  });
});
