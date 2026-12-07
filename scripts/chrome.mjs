// Launches Chromium with the built extension loaded, for scripts/dev.mjs and
// scripts/e2e.mjs.
//
// The extension is loaded through the DevTools Protocol's Extensions domain
// rather than --load-extension, which branded Chrome ignores. The same call
// reloads it after a rebuild. (chrome.runtime.reload() unloads an extension
// loaded from the command line and does not bring it back.)
import { access, readdir } from "node:fs/promises";
import { basename, dirname, join, relative } from "node:path";
import { chromium } from "playwright-core";

const BUILD_PATTERN = /^chromium-(\d+)$/u;
const WORKER_START_TIMEOUT_MS = 15_000;

/**
 * Open a browser on `profile` and load the unpacked extension at `extensionPath`.
 * Returns the browser context, the extension's origin, and `reload()`, which
 * reloads the extension from disk and resolves once its new service worker runs.
 * Chrome closes the extension's own tabs when it reloads.
 */
export async function launchWithExtension(profile, extensionPath, { headless = false } = {}) {
  const context = await chromium.launchPersistentContext(profile, {
    ...(await browserOptions()),
    headless,
    viewport: headless ? { width: 1280, height: 800 } : null,
    // Playwright disables extensions by default, which would block a reload.
    ignoreDefaultArgs: ["--disable-extensions"],
    args: ["--enable-unsafe-extension-debugging"],
  });
  const devtools = await context.browser().newBrowserCDPSession();

  let origin;
  async function load() {
    const next = context.waitForEvent("serviceworker", {
      predicate: (worker) => origin === undefined || worker.url().startsWith(origin),
      timeout: WORKER_START_TIMEOUT_MS,
    });
    // Handled below; this keeps a failed load from leaving it unobserved.
    next.catch(() => undefined);
    const { id } = await devtools.send("Extensions.loadUnpacked", { path: extensionPath });
    origin = `chrome-extension://${id}`;
    const worker = await next;
    if (!worker.url().startsWith(origin)) throw new Error(`Unexpected service worker ${worker.url()}`);
  }

  await load();
  return { context, origin, reload: load };
}

/** CHROME_PATH, else Chrome for Testing as Playwright installs it, else the installed Google Chrome. */
export async function browserOptions() {
  if (process.env.CHROME_PATH) return { executablePath: process.env.CHROME_PATH };
  const testing = await findChromeForTesting();
  return testing ? { executablePath: testing } : { channel: "chrome" };
}

/** The build this playwright-core expects, or else the newest one installed. */
async function findChromeForTesting() {
  const expected = chromium.executablePath();
  if (await exists(expected)) return expected;

  // Every build directory has the same layout inside.
  const buildDir = findBuildDir(expected);
  if (!buildDir) return undefined;
  const cache = dirname(buildDir);
  const inside = relative(buildDir, expected);
  const builds = (await readdir(cache).catch(() => []))
    .filter((name) => BUILD_PATTERN.test(name))
    .sort((a, b) => buildNumber(b) - buildNumber(a));
  for (const build of builds) {
    const candidate = join(cache, build, inside);
    if (await exists(candidate)) return candidate;
  }
  return undefined;
}

function findBuildDir(path) {
  for (let dir = dirname(path); dir !== dirname(dir); dir = dirname(dir)) {
    if (BUILD_PATTERN.test(basename(dir))) return dir;
  }
  return undefined;
}

function buildNumber(name) {
  return Number(BUILD_PATTERN.exec(name)?.[1] ?? 0);
}

async function exists(path) {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}
