import { describe, expect, it } from "vitest";
import { addScriptsNotice, pageHasScripts, SCRIPTS_NOTICE_ATTRIBUTE } from "../src/shared/site-notice.js";

const SETTINGS = "chrome-extension://abcdefghijklmnopabcdefghijklmnop/popup.html#website-scripts";
const OFF = { settingsUrl: SETTINGS };

describe("pageHasScripts", () => {
  it("finds inline, external and module scripts", () => {
    expect(pageHasScripts("<p>hi</p><script>run()</script>")).toBe(true);
    expect(pageHasScripts('<SCRIPT SRC="app.js"></SCRIPT>')).toBe(true);
    expect(pageHasScripts('<script type="module" src="app.js"></script>')).toBe(true);
    expect(pageHasScripts("<script type=text/javascript>run()</script>")).toBe(true);
    expect(pageHasScripts("<script type='text/javascript; charset=utf-8'>run()</script>")).toBe(true);
  });

  it("ignores pages without scripts, data blocks and commented-out scripts", () => {
    expect(pageHasScripts("<h1>A page</h1><p>about scripts and &lt;script&gt; tags</p>")).toBe(false);
    expect(pageHasScripts('<script type="application/ld+json">{"@type":"WebSite"}</script>')).toBe(false);
    expect(pageHasScripts('<script type="importmap">{}</script>')).toBe(false);
    expect(pageHasScripts('<script type="text/template"><p>{{name}}</p></script>')).toBe(false);
    expect(pageHasScripts("<!-- <script>old()</script> --><p>hi</p>")).toBe(false);
    expect(pageHasScripts("<scripted>not a script</scripted>")).toBe(false);
  });
});

describe("addScriptsNotice", () => {
  it("goes right after the body tag", () => {
    const html = '<!doctype html><html><head><title>t</title></head><body class="home"><h1>Site</h1></body></html>';
    const result = addScriptsNotice(html, OFF);
    expect(result.startsWith('<!doctype html><html><head><title>t</title></head><body class="home"><div ')).toBe(true);
    expect(result.endsWith("<h1>Site</h1></body></html>")).toBe(true);
    expect(result).toContain(SCRIPTS_NOTICE_ATTRIBUTE);
  });

  it("goes after the head when the page writes no body tag, and at the end when it writes neither", () => {
    const afterHead = addScriptsNotice("<!doctype html><head><title>t</title></head><h1>Site</h1>", OFF);
    expect(afterHead.startsWith("<!doctype html><head><title>t</title></head><div ")).toBe(true);
    const bare = addScriptsNotice("<!doctype html><h1>Site</h1><script>run()</script>", OFF);
    expect(bare.startsWith("<!doctype html><h1>Site</h1><script>run()</script><div ")).toBe(true);
  });

  it("is ASCII, so it survives a page in any encoding", () => {
    expect(addScriptsNotice("", OFF)).toMatch(/^[\x20-\x7e]*$/u);
  });

  it("says how to switch scripts on while they are off", () => {
    const notice = addScriptsNotice("", OFF);
    expect(notice).toContain("Under <b>Website scripts</b>, switch on <b>Run website scripts</b>.");
    expect(notice).not.toContain("site domain");
    expect(notice).not.toContain("Open in sandbox");
  });

  it("links to the settings by their full address, in a tab that cannot reach back", () => {
    const notice = addScriptsNotice('<body><a href="/popup.html">a site link</a>', OFF);
    expect(notice).toContain(`<a href="${SETTINGS}" target="_blank" rel="noopener">`);
    const quoted = addScriptsNotice("", { ...OFF, settingsUrl: 'x"><script>' });
    expect(quoted).toContain('href="x&quot;>&lt;script>"');
  });

  it("offers the page in the sandbox when the sandbox is in use", () => {
    const sandbox = "http://gjmlbm6ay76tozpdup3m5qf26r47ix2foqo4ttz27i5baisrjwca.localhost:8791/docs/a%20b.html";
    const notice = addScriptsNotice("", { settingsUrl: SETTINGS, sandboxUrl: sandbox });
    expect(notice).toContain(`<a class="go" href="${sandbox}" rel="noopener noreferrer">Open in sandbox</a>`);
    expect(notice).toContain("switch on <b>Open sandbox automatically</b>");
    expect(notice).toContain(`<a href="${SETTINGS}" target="_blank" rel="noopener">`);
    expect(notice).not.toContain("Run website scripts");
    expect(notice.match(/href=/gu)).toHaveLength(2);
    const quoted = addScriptsNotice("", { ...OFF, sandboxUrl: 'x"><script>' });
    expect(quoted).toContain('href="x&quot;>&lt;script>"');
  });

  it("runs no script and loads nothing itself", () => {
    for (const notice of [addScriptsNotice("", OFF), addScriptsNotice("", { ...OFF, sandboxUrl: "https://a.example/" })]) {
      expect(notice).not.toMatch(/<script|src=|url\(|\son\w+=|<form|<button/iu);
    }
    expect(addScriptsNotice("", OFF).match(/href=/gu)).toHaveLength(1);
  });
});
