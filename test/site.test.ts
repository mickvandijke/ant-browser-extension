import { describe, expect, it } from "vitest";
import { parseStreamUrl } from "../src/shared/link.js";
import { fileNameOf, resolveFilesPath, resolvePagePath, resolveSitePath, rewriteSitePage, rewriteSiteStylesheet, siteIndexOf, sitePath } from "../src/shared/site.js";

const ADDRESS = "134e4537ad1b2e29f0dc48f8e025a560989e91055ebf1c66bca2208ca8bba889";
const OTHER = "711c7e20006ff3e0ac6c1f3063286a0c1a3e4c409642e8c526173fa60bb7078a";
const ORIGIN = "chrome-extension://abcdefghijklmnopabcdefghijklmnop";
const NAMES = new Set(["index.html", "style.css", "docs/index.html", "docs/guide.html", "a b.html"]);

describe("siteIndexOf", () => {
  it("finds an index page at the root, which makes a manifest a website", () => {
    expect(siteIndexOf(NAMES)).toBe("index.html");
    expect(siteIndexOf(new Set(["index.htm", "style.css"]))).toBe("index.htm");
    expect(siteIndexOf(new Set(["index.htm", "index.html"]))).toBe("index.html");
  });

  it("finds none in a set of files that is not a website", () => {
    expect(siteIndexOf(new Set(["notes.txt", "page.html", "docs/index.html"]))).toBeUndefined();
    expect(siteIndexOf(new Set(["Index.html", "index.HTML", "index.html.bak", "index.xhtml", "default.htm"]))).toBeUndefined();
    expect(siteIndexOf(new Set())).toBeUndefined();
  });

  it("finds a directory's own index page", () => {
    expect(siteIndexOf(NAMES, "docs/")).toBe("docs/index.html");
    expect(siteIndexOf(new Set(["index.html", "old/index.htm"]), "old/")).toBe("old/index.htm");
    expect(siteIndexOf(NAMES, "missing/")).toBeUndefined();
  });
});

describe("resolveSitePath", () => {
  it("serves the index at the root and inside directories", () => {
    expect(resolveSitePath(NAMES, "")).toEqual({ kind: "entry", entry: "index.html" });
    expect(resolveSitePath(NAMES, "docs/")).toEqual({ kind: "entry", entry: "docs/index.html" });
    expect(resolveSitePath(NAMES, "style.css")).toEqual({ kind: "entry", entry: "style.css" });
    expect(resolveSitePath(NAMES, "a b.html")).toEqual({ kind: "entry", entry: "a b.html" });
  });

  it("serves index.htm where a directory has no index.html", () => {
    const names = new Set(["index.htm", "old/index.htm", "new/index.html", "new/index.htm"]);
    expect(resolveSitePath(names, "")).toEqual({ kind: "entry", entry: "index.htm" });
    expect(resolveSitePath(names, "old/")).toEqual({ kind: "entry", entry: "old/index.htm" });
    expect(resolveSitePath(names, "old")).toEqual({ kind: "redirect", path: "old/" });
    expect(resolveSitePath(names, "new/")).toEqual({ kind: "entry", entry: "new/index.html" });
  });

  it("redirects a directory named without its slash", () => {
    expect(resolveSitePath(NAMES, "docs")).toEqual({ kind: "redirect", path: "docs/" });
  });

  it("reports what the site does not have", () => {
    expect(resolveSitePath(NAMES, "missing.html")).toEqual({ kind: "missing" });
    expect(resolveSitePath(NAMES, "style.css/")).toEqual({ kind: "missing" });
    expect(resolveSitePath(NAMES, "Index.html")).toEqual({ kind: "missing" });
    expect(resolveSitePath(new Set(["docs/index.html"]), "")).toEqual({ kind: "missing" });
  });
});

describe("resolvePagePath", () => {
  it("serves a one-file website's page at its root", () => {
    expect(resolvePagePath("")).toEqual({ kind: "entry", entry: "index.html" });
  });

  it("sends the page's own name to the root", () => {
    expect(resolvePagePath("comic.html")).toEqual({ kind: "redirect", path: "" });
    expect(resolvePagePath("Home.HTM")).toEqual({ kind: "redirect", path: "" });
  });

  it("has no other file", () => {
    expect(resolvePagePath("style.css")).toEqual({ kind: "missing" });
    expect(resolvePagePath("docs/")).toEqual({ kind: "missing" });
    expect(resolvePagePath("docs/page.html")).toEqual({ kind: "missing" });
  });
});

describe("resolveFilesPath", () => {
  const FILES = new Set(["notes.txt", "page.html", "docs/index.html"]);

  it("lists the files of a manifest that is not a website at its root", () => {
    expect(resolveFilesPath(FILES, "")).toEqual({ kind: "files" });
    expect(resolveFilesPath(new Set(), "")).toEqual({ kind: "files" });
  });

  it("opens the only file of a manifest of one", () => {
    expect(resolveFilesPath(new Set(["film.mp4"]), "")).toEqual({ kind: "file", entry: "film.mp4" });
  });

  it("names a file by its exact path, and serves no folder index", () => {
    expect(resolveFilesPath(FILES, "notes.txt")).toEqual({ kind: "file", entry: "notes.txt" });
    expect(resolveFilesPath(FILES, "docs/index.html")).toEqual({ kind: "file", entry: "docs/index.html" });
    expect(resolveFilesPath(FILES, "docs/")).toEqual({ kind: "missing" });
    expect(resolveFilesPath(FILES, "docs")).toEqual({ kind: "missing" });
    expect(resolveFilesPath(FILES, "other.txt")).toEqual({ kind: "missing" });
  });
});

describe("fileNameOf", () => {
  it("is what a path ends in", () => {
    expect(fileNameOf("lucky.jpg")).toBe("lucky.jpg");
    expect(fileNameOf("music/Three tones.mp3")).toBe("Three tones.mp3");
    expect(fileNameOf("music/")).toBe("");
  });
});

describe("site URLs", () => {
  it("writes and reads paths inside a website", () => {
    expect(sitePath(ADDRESS, "")).toBe(`/ant/${ADDRESS}/`);
    expect(sitePath(ADDRESS, "docs/a b.html")).toBe(`/ant/${ADDRESS}/docs/a%20b.html`);
    expect(parseStreamUrl(new URL(`${ORIGIN}${sitePath(ADDRESS, "docs/a b.html")}`))).toEqual({
      source: { link: `ant://${ADDRESS}` },
      download: false,
      site: "docs/a b.html",
    });
    expect(parseStreamUrl(new URL(`${ORIGIN}/ant/${ADDRESS}/`))).toMatchObject({ site: "" });
    // A typed link arrives with its slashes encoded.
    expect(parseStreamUrl(new URL(`${ORIGIN}/ant/${ADDRESS}%2Fdocs%2Fguide.html`))).toMatchObject({ site: "docs/guide.html" });
    expect(parseStreamUrl(new URL(`${ORIGIN}/ant/${ADDRESS}`))).not.toHaveProperty("site");
  });

});

describe("rewriteSitePage", () => {
  it("points ant:// links and embeds at the extension", () => {
    const html = [
      `<a href="ant://${OTHER}">file</a>`,
      `<a href='ant://${OTHER}/docs/'>site</a>`,
      `<img src=ant://${OTHER} alt=x>`,
      `<video poster="ant://${OTHER}" src="ant://wUFOabc#clip.mp4"></video>`,
    ].join("\n");
    expect(rewriteSitePage(html, ADDRESS)).toBe(
      [
        `<a href="/ant/${OTHER}">file</a>`,
        `<a href='/ant/${OTHER}/docs/'>site</a>`,
        `<img src="/ant/${OTHER}" alt=x>`,
        `<video poster="/ant/${OTHER}" src="/ant/wUFOabc?entry=clip.mp4"></video>`,
      ].join("\n"),
    );
  });

  it("moves links from the site's root under the site's own path", () => {
    const html = `<link rel="stylesheet" href="/assets/site.css"><a href=/about.html>About</a><p style="background: url('/bg.png')">`;
    expect(rewriteSitePage(html, ADDRESS)).toBe(
      `<link rel="stylesheet" href="/ant/${ADDRESS}/assets/site.css"><a href="/ant/${ADDRESS}/about.html">About</a><p style="background: url('/ant/${ADDRESS}/bg.png')">`,
    );
    expect(rewriteSiteStylesheet(`@import "/base.css"; body { background: url(/bg.png) }`, ADDRESS)).toBe(
      `@import "/ant/${ADDRESS}/base.css"; body { background: url(/ant/${ADDRESS}/bg.png) }`,
    );
  });

  it("leaves everything else alone", () => {
    const html = `<a href="https://autonomi.com">ant://${OTHER}</a><a href="guide/">Guide</a><img src="//cdn.example/x.png"><p data-x="ant://${OTHER}">`;
    expect(rewriteSitePage(html, ADDRESS)).toBe(html);
    expect(rewriteSiteStylesheet(`body { background: url(bg.png) url(//cdn.example/x.png) }`, ADDRESS)).toBe(
      `body { background: url(bg.png) url(//cdn.example/x.png) }`,
    );
  });
});
