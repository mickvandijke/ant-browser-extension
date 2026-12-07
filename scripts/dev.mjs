// Development loop: build and watch, open a browser with the extension loaded,
// and reload the extension after every rebuild.
// Usage: npm run dev [-- ant://<link> | --example]   (env: CHROME_PATH, PORT, ANT_DEV_PROFILE)
import { join, relative } from "node:path";
import { build, dist, root } from "./build.mjs";
import { launchWithExtension } from "./chrome.mjs";
import { EXAMPLE_DIR, serveDirectory } from "./serve.mjs";

/** Several bundles finish within moments of one save; reload once for all of them. */
const RELOAD_DEBOUNCE_MS = 200;
/** Kept between runs, so settings survive a restart. Delete it for a clean start. */
const profile = process.env.ANT_DEV_PROFILE ?? join(root, ".dev-profile");
const profileName = relative(root, profile).startsWith("..") ? profile : `${relative(root, profile)}/`;
const startLink = process.argv.slice(2).find((argument) => /^ant:/iu.test(argument));
const showExample = process.argv.includes("--example");

const changed = new Set();
let failed = false;
let timer;
let reloading = Promise.resolve();
let stopping = false;

const stopWatching = await build({
  watch: true,
  onBuild(result) {
    changed.add(result.changed);
    failed ||= !result.ok;
    clearTimeout(timer);
    timer = setTimeout(() => (reloading = reloading.then(reloadExtension)), RELOAD_DEBOUNCE_MS);
  },
});

// HEADLESS=1 is for checking this script itself; development wants a window.
const { context, origin, reload } = await launchWithExtension(profile, dist, {
  headless: process.env.HEADLESS === "1",
}).catch(async (error) => {
  await stopWatching();
  if (String(error?.message).includes("ProcessSingleton")) {
    log(`Another browser is using ${profileName}; close it (or its npm run dev), or set ANT_DEV_PROFILE to another folder.`);
    process.exit(1);
  }
  throw error;
});
log(`Extension ${origin} loaded; browser profile in ${profileName}`);

// --example serves examples/gallery and opens it in place of the viewer.
const example = showExample ? await serveDirectory(EXAMPLE_DIR, Number(process.env.PORT ?? 0)) : undefined;
if (example) log(`Example site at ${example.url}`);
const start = context.pages()[0] ?? (await context.newPage());
await start.goto(example?.url ?? `${origin}/viewer.html${startLink ? `#${startLink}` : ""}`);
log("Watching src/ and static/; the extension reloads after each change. Close the browser or press Ctrl+C to stop.");

context.on("close", () => void stop());
process.once("SIGINT", () => void stop());
process.once("SIGTERM", () => void stop());

async function reloadExtension() {
  if (stopping) return;
  const bundles = [...changed].sort().join(", ");
  changed.clear();
  if (failed) {
    failed = false;
    log(`Build failed (${bundles}); not reloading`);
    return;
  }
  const started = Date.now();
  try {
    // Chrome closes the extension's own tabs when it reloads; reopen them after.
    const extensionUrls = context.pages().map((page) => page.url()).filter((url) => url.startsWith(origin));
    const webTabs = context.pages().filter((page) => /^https?:/u.test(page.url()));

    await reload();

    for (const url of extensionUrls) {
      const page = await context.newPage();
      await page.goto(url).catch(() => undefined);
    }
    // Content scripts in open pages lose their extension when it reloads.
    for (const page of webTabs) if (!page.isClosed()) await page.reload().catch(() => undefined);

    const tabs = extensionUrls.length + webTabs.length;
    const refreshed = tabs ? `; refreshed ${tabs} tab${tabs === 1 ? "" : "s"}` : "";
    log(`Reloaded (${bundles}) in ${((Date.now() - started) / 1000).toFixed(1)} s${refreshed}`);
  } catch (error) {
    if (!stopping) log(`Reload failed: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`);
  }
}

async function stop() {
  if (stopping) return;
  stopping = true;
  clearTimeout(timer);
  await stopWatching();
  example?.close();
  await context.close().catch(() => undefined);
  process.exit(0);
}

function log(message) {
  console.log(`[dev] ${message}`);
}
