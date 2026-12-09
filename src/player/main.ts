import { isAntLink, parseSource, streamPath } from "../shared/link.js";
import { parsePlayerUrl, PLAYER_FLAGS, PLAYER_MESSAGE, type PlayerMessage } from "../shared/player.js";

/**
 * Plays one file inside a page's frame. The file URL is served by the
 * extension's service worker with byte ranges, so the video streams and seeks
 * rather than downloading first, and stays open while this frame is open.
 */
const video = byId<HTMLVideoElement>("video");
const errorBox = byId<HTMLElement>("error");

const request = parsePlayerUrl(new URL(location.href));
if (!request) {
  fail("This player was given no Autonomi link.");
} else {
  const { source, options } = request;
  for (const flag of PLAYER_FLAGS) if (options[flag]) video.setAttribute(flag, "");
  // The attribute only sets the default; autoplay needs the muted state itself.
  video.muted = Boolean(options.muted);
  if (options.preload) video.setAttribute("preload", options.preload);
  if (options.controlslist) video.setAttribute("controlslist", options.controlslist);
  const poster = options.poster && posterUrl(options.poster);
  if (poster) video.poster = poster;
  video.addEventListener("loadedmetadata", () => {
    post({ type: PLAYER_MESSAGE, event: "size", width: video.videoWidth, height: video.videoHeight });
    post({ type: PLAYER_MESSAGE, event: "ready" });
  });
  video.addEventListener("error", () => fail(video.error?.message || "This file could not be played."));
  video.src = streamPath(source);
}

/** An `ant://` poster streams like the video; a web poster loads as it is. */
function posterUrl(value: string): string | undefined {
  if (isAntLink(value)) {
    const source = parseSource(value);
    return source ? streamPath(source) : undefined;
  }
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" || url.protocol === "data:" ? url.href : undefined;
  } catch {
    return undefined;
  }
}

function fail(message: string): void {
  errorBox.textContent = message;
  errorBox.hidden = false;
  post({ type: PLAYER_MESSAGE, event: "error", message });
}

/** Only sizes and states go to the page; nothing it could not see anyway. */
function post(message: PlayerMessage): void {
  if (window.parent !== window) window.parent.postMessage(message, "*");
}

function byId<Element extends HTMLElement>(id: string): Element {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Missing #${id}`);
  return element as Element;
}
