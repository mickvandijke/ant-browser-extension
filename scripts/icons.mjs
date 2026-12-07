// Renders the extension icons from the Autonomi mark, with the same Chrome the
// end-to-end tests use. The PNGs are kept in static/icons, so building needs no
// browser; run this again only when the mark changes.
// Usage: npm run icons   (env: CHROME_PATH)
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { root } from "./build.mjs";
import { browserOptions } from "./chrome.mjs";

const ICONS_DIR = join(root, "static", "icons");
const MARK_FILE = join(ICONS_DIR, "autonomi-mark.svg");

/**
 * Artwork size inside each icon. Chrome's store guidance puts 96 px of
 * artwork in the 128 px icon; the toolbar sizes keep a pixel of margin.
 */
const ICONS = [
  { size: 16, artwork: 14 },
  { size: 32, artwork: 30 },
  { size: 48, artwork: 44 },
  { size: 128, artwork: 96 },
];

const mark = await readFile(MARK_FILE, "utf8");
const browser = await chromium.launch(await browserOptions());
try {
  for (const { size, artwork } of ICONS) {
    const page = await browser.newPage({ viewport: { width: size, height: size } });
    const inset = (size - artwork) / 2;
    await page.setContent(
      `<style>html,body{margin:0;background:transparent}svg{position:absolute;left:${inset}px;top:${inset}px;width:${artwork}px;height:${artwork}px}</style>${mark}`,
    );
    const file = join(ICONS_DIR, `icon-${size}.png`);
    await page.screenshot({ path: file, omitBackground: true });
    await page.close();
    console.log(`Wrote ${file}`);
  }
} finally {
  await browser.close();
}
