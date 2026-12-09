import { PLAYER_PAGE } from "./constants.js";
import { formatSource, parseViewerHash, type AntSource } from "./link.js";

/**
 * A web page cannot stream from the extension: Chrome passes only the
 * extension's own pages to its service worker, so a page's request for a file
 * URL finds nothing. A page's `<video src="ant://…">` is therefore played in a
 * frame of the extension's player page, which streams it with byte ranges and
 * seeks like any other video. These are the frame's URL and its messages.
 */

/** `<video>` attributes the player copies, as flags and as values. */
export const PLAYER_FLAGS = ["controls", "autoplay", "muted", "loop", "playsinline", "disablepictureinpicture", "disableremoteplayback"] as const;
export const PLAYER_VALUES = ["preload", "poster", "controlslist"] as const;

export type PlayerOptions = Partial<Record<(typeof PLAYER_FLAGS)[number], boolean> & Record<(typeof PLAYER_VALUES)[number], string>>;

/** Marks messages from the player frame to the content script. */
export const PLAYER_MESSAGE = "ant-player";

export type PlayerMessage =
  | { readonly type: typeof PLAYER_MESSAGE; readonly event: "size"; readonly width: number; readonly height: number }
  | { readonly type: typeof PLAYER_MESSAGE; readonly event: "ready" }
  | { readonly type: typeof PLAYER_MESSAGE; readonly event: "error"; readonly message: string };

/** Extension-relative URL of the player for a source: options in the query, the link in the fragment. */
export function playerPath(source: AntSource, options: PlayerOptions): string {
  const query = new URLSearchParams();
  for (const flag of PLAYER_FLAGS) if (options[flag]) query.set(flag, "");
  for (const name of PLAYER_VALUES) {
    const value = options[name];
    if (value !== undefined) query.set(name, value);
  }
  const search = query.toString();
  return `/${PLAYER_PAGE}${search ? `?${search}` : ""}#${formatSource(source)}`;
}

/** Read the player's URL back; `undefined` if its fragment is not a link. */
export function parsePlayerUrl(url: URL): { source: AntSource; options: PlayerOptions } | undefined {
  const source = parseViewerHash(url.hash);
  if (!source) return undefined;
  const options: PlayerOptions = {};
  for (const flag of PLAYER_FLAGS) if (url.searchParams.has(flag)) options[flag] = true;
  for (const name of PLAYER_VALUES) {
    const value = url.searchParams.get(name);
    if (value !== null) options[name] = value;
  }
  return { source, options };
}

export function isPlayerMessage(data: unknown): data is PlayerMessage {
  return typeof data === "object" && data !== null && (data as { type?: unknown }).type === PLAYER_MESSAGE;
}
