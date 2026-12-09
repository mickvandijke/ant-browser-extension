// Serves a directory over local HTTP, for the example site. Content scripts run
// on http pages without extra permissions, unlike file:// pages.
// Usage: node scripts/serve.mjs [directory]   (env: PORT, default 8080)
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { extname, join, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { root } from "./build.mjs";

export const EXAMPLE_DIR = join(root, "examples", "gallery");
const DEFAULT_PORT = 8080;
const HOST = "127.0.0.1";

const TYPES = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".txt": "text/plain; charset=utf-8",
  ".woff2": "font/woff2",
};

/** Serve `directory` on `port` (0 picks a free one). Resolves to its URL and a close function. */
export async function serveDirectory(directory, port = DEFAULT_PORT) {
  const base = resolve(directory);
  const server = createServer(async (request, response) => {
    try {
      const path = decodeURIComponent(new URL(request.url ?? "/", "http://localhost").pathname);
      let file = resolve(join(base, path));
      if (file !== base && !file.startsWith(base + sep)) throw new Error("outside the served directory");
      if ((await stat(file)).isDirectory()) file = join(file, "index.html");
      const body = await readFile(file);
      response.writeHead(200, {
        "Content-Type": TYPES[extname(file)] ?? "application/octet-stream",
        "Cache-Control": "no-store",
      });
      response.end(body);
    } catch {
      response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      response.end("not found");
    }
  });
  await new Promise((resolveListen, reject) => {
    server.once("error", reject);
    server.listen(port, HOST, resolveListen);
  });
  return { url: `http://${HOST}:${server.address().port}/`, close: () => server.close() };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const directory = process.argv[2] ?? EXAMPLE_DIR;
  const { url } = await serveDirectory(directory, Number(process.env.PORT ?? DEFAULT_PORT));
  console.log(`Serving ${directory} at ${url}`);
  console.log("Open it in a browser with the extension installed, or run `npm run dev -- --example`. Ctrl+C stops.");
}
