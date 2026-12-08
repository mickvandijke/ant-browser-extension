import { ANT_LINK_PREFIX, BLOCK_TIMEOUT_MS, STREAM_BLOCK_BYTES, STREAM_PATH_PREFIX, VIEWER_PAGE } from "../shared/constants.js";
import { displayFileName, isActiveDocumentType, isTextual, previewKind } from "../shared/content-type.js";
import { parseStreamUrl, viewerPath, type AntSource } from "../shared/link.js";
import { parseRange } from "../shared/range.js";
import { askHost } from "./offscreen.js";

/** Request destinations that execute what they load. Network content never runs as extension code. */
const EXECUTABLE_DESTINATIONS = new Set<string>([
  "script",
  "worker",
  "sharedworker",
  "serviceworker",
  "audioworklet",
  "paintworklet",
  "xslt",
]);

/** Destinations that render a response as a document. */
const DOCUMENT_DESTINATIONS = new Set<string>(["document", "iframe", "frame", "object", "embed", "fencedframe"]);

/**
 * Applied to streamed responses. Documents made from network content get an
 * opaque origin and no script, so they cannot reach extension APIs.
 */
const SANDBOX_POLICY = "sandbox; default-src 'none'; img-src 'self' data: blob:; media-src 'self'; style-src 'unsafe-inline'";

/**
 * Audio and video opened directly become Chrome's built-in player, which then
 * requests the file again with byte ranges. A sandboxed player has an opaque
 * origin, so those requests would bypass this service worker and fail. The
 * player runs no page script, and active types never reach it (they are served
 * as plain text to documents), so it keeps the extension origin and only this
 * policy, which loads nothing but media from the extension. Chrome's PDF viewer
 * refuses to render in a sandbox either, and runs no page script, so PDFs get
 * no policy.
 */
const MEDIA_POLICY = "default-src 'none'; media-src 'self'; style-src 'unsafe-inline'";

function contentSecurityPolicy(contentType: string): string | undefined {
  if (contentType === "application/pdf") return undefined;
  const kind = previewKind(contentType);
  return kind === "video" || kind === "audio" ? MEDIA_POLICY : SANDBOX_POLICY;
}

/**
 * Answer a request for `chrome-extension://<id>/ant/<link>` with the file's bytes.
 *
 * Supports HEAD and single byte ranges, so `<video>` and `<audio>` seek
 * natively and the browser's download manager can save large files without
 * holding them in memory. Returns `undefined` for any other URL.
 */
export function handleStreamFetch(request: Request, page?: string): Promise<Response> | undefined {
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || !url.pathname.startsWith(STREAM_PATH_PREFIX)) return undefined;
  const parsed = parseStreamUrl(url);
  if (!parsed) {
    // Opened as a page, the viewer explains what is wrong with the link.
    if (request.mode === "navigate") {
      return Promise.resolve(Response.redirect(viewerUrl(url.pathname.slice(STREAM_PATH_PREFIX.length)), 302));
    }
    return Promise.resolve(textResponse(400, "Not an Autonomi link"));
  }
  return route(request, parsed.source, parsed.download, page).catch((error: unknown) =>
    textResponse(502, `Could not load ${parsed.source.link}\n\n${error instanceof Error ? error.message : String(error)}`),
  );
}

/**
 * Opened as a page, a link to one file is the file itself, which the browser
 * shows or downloads as it would any other. A manifest of several files has
 * no single file to show, so it goes to the viewer's list instead.
 */
async function route(request: Request, source: AntSource, download: boolean, page?: string): Promise<Response> {
  if (request.mode === "navigate" && !download && source.entry === undefined) {
    const description = await askHost({ type: "describe", link: source.link });
    if (description.kind === "manifest" && description.entries.length !== 1) {
      return Response.redirect(chrome.runtime.getURL(viewerPath(source)), 302);
    }
  }
  return serve(request, source, download, page);
}

function viewerUrl(encodedBody: string): string {
  let body = encodedBody;
  try {
    body = decodeURIComponent(encodedBody);
  } catch {
    // Show it as it came.
  }
  return chrome.runtime.getURL(`/${VIEWER_PAGE}#${ANT_LINK_PREFIX}${body}`);
}

async function serve(request: Request, source: AntSource, download: boolean, page?: string): Promise<Response> {
  if (EXECUTABLE_DESTINATIONS.has(request.destination)) {
    return textResponse(403, "Autonomi content is never executed as extension code");
  }
  if (request.method !== "GET" && request.method !== "HEAD") {
    return textResponse(405, "Method not allowed");
  }
  // A download has no page; the file stays open only while it transfers.
  const info = await askHost({ type: "open", source, ...(page && !download ? { page } : {}) });
  const range = parseRange(request.headers.get("range"), info.size);
  if (!range) {
    return new Response(null, {
      status: 416,
      headers: { "Accept-Ranges": "bytes", "Content-Range": `bytes */${info.size}`, "Cache-Control": "no-store" },
    });
  }
  const isDocument = request.mode === "navigate" || DOCUMENT_DESTINATIONS.has(request.destination);
  // Opened as a page, text is shown as text: active types must not run, and
  // the browser would download other text types, such as Markdown, instead.
  const contentType =
    isDocument && (isActiveDocumentType(info.contentType) || isTextual(info.contentType))
      ? "text/plain; charset=utf-8"
      : info.contentType;
  const length = range.end - range.start + 1;
  const headers = new Headers({
    "Accept-Ranges": "bytes",
    "Cache-Control": "no-store",
    "Content-Disposition": `${download ? "attachment" : "inline"}; filename*=UTF-8''${encodeURIComponent(displayFileName(info.name, info.contentType))}`,
    "Content-Length": String(length),
    "Content-Type": contentType,
    "X-Content-Type-Options": "nosniff",
  });
  const policy = contentSecurityPolicy(contentType);
  if (policy) headers.set("Content-Security-Policy", policy);
  if (range.partial) headers.set("Content-Range", `bytes ${range.start}-${range.end}/${info.size}`);
  const status = range.partial ? 206 : 200;
  if (request.method === "HEAD" || length === 0) return new Response(null, { status, headers });
  // A download is a bulk transfer; it waits behind page resources and players.
  return new Response(rangeStream(source, range.start, range.end, download), { status, headers });
}

function rangeStream(source: AntSource, start: number, end: number, background: boolean): ReadableStream<Uint8Array> {
  let offset = start;
  let cancelled = false;
  return new ReadableStream<Uint8Array>(
    {
      async pull(controller) {
        if (offset > end) {
          controller.close();
          return;
        }
        const length = Math.min(STREAM_BLOCK_BYTES, end - offset + 1);
        const bytes = await withTimeout(askHost({ type: "read", source, start: offset, length, background }), BLOCK_TIMEOUT_MS);
        if (cancelled) return;
        if (bytes.byteLength !== length) {
          throw new Error(`Read ${bytes.byteLength} bytes at ${offset}, expected ${length}`);
        }
        controller.enqueue(bytes);
        offset += length;
        if (offset > end) controller.close();
      },
      cancel() {
        cancelled = true;
      },
    },
    // Pull one block at a time; the player's own buffering decides how far ahead to read.
    { highWaterMark: 1 },
  );
}

function withTimeout<Value>(promise: Promise<Value>, milliseconds: number): Promise<Value> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Timed out waiting for Autonomi data")), milliseconds);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

function textResponse(status: number, body: string): Response {
  return new Response(body, {
    status,
    headers: {
      "Cache-Control": "no-store",
      "Content-Type": "text/plain; charset=utf-8",
      "Content-Security-Policy": SANDBOX_POLICY,
    },
  });
}
