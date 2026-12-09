import {
  ADDRESS_HEX_LENGTH,
  ANT_LINK_PREFIX,
  MAX_LINK_LENGTH,
  STREAM_PATH_PREFIX,
  VIEWER_PAGE,
} from "./constants.js";

/**
 * One Autonomi file: an `ant://` link, plus the path or name of one entry when
 * the link is a manifest. In a page the entry is written as the link's fragment,
 * for example `ant://manifest/...#photos/cat.jpg`.
 */
export interface AntSource {
  readonly link: string;
  readonly entry?: string;
}

const HEX_PATTERN = /^[0-9a-f]+$/iu;
const SITE_BODY_PATTERN = new RegExp(`^([0-9a-f]{${ADDRESS_HEX_LENGTH}})/(.*)$`, "iu");
const ANT_SCHEME_PATTERN = /^ant:\/\//iu;
const ENCODED_ANT_SCHEME_PATTERN = /^ant%3a(?:%2f|\/){2}/iu;
const WHITESPACE_PATTERN = /\s/u;

/** Whether an attribute value or typed text names an Autonomi resource. */
export function isAntLink(value: string): boolean {
  return ANT_SCHEME_PATTERN.test(value.trim());
}

/**
 * Turn what a user typed, pasted, or wrote in a page into a source.
 *
 * Accepts `ant://` links (scheme in any case, percent-encoded or not) and the
 * bare forms people paste: a 64-character hex address or `manifest/...`.
 * Returns `undefined` for anything else. The link body itself is validated by
 * the core when the file is opened.
 */
export function parseSource(input: string): AntSource | undefined {
  let text = input.trim();
  if (ENCODED_ANT_SCHEME_PATTERN.test(text)) {
    try {
      text = decodeURIComponent(text);
    } catch {
      return undefined;
    }
  }
  if (!ANT_SCHEME_PATTERN.test(text)) {
    if (text.length === ADDRESS_HEX_LENGTH && HEX_PATTERN.test(text)) text = ANT_LINK_PREFIX + text;
    else if (text.startsWith("manifest/")) text = ANT_LINK_PREFIX + text;
    else return undefined;
  }
  let body = text.slice(ANT_LINK_PREFIX.length);
  let entry: string | undefined;
  const fragmentStart = body.indexOf("#");
  if (fragmentStart >= 0) {
    entry = safeDecode(body.slice(fragmentStart + 1)) || undefined;
    body = body.slice(0, fragmentStart);
  }
  // Link bodies are hex or base64url, so any escapes come from a URL that
  // carried the link, such as a search engine's query string.
  body = safeDecode(body) ?? "";
  const encodedFragmentStart = entry === undefined ? body.indexOf("#") : -1;
  if (encodedFragmentStart >= 0) {
    entry = body.slice(encodedFragmentStart + 1) || undefined;
    body = body.slice(0, encodedFragmentStart);
  }
  // A trailing slash is a common artifact of address bars and copy/paste.
  body = body.replace(/\/+$/u, "");
  if (!body || body.length > MAX_LINK_LENGTH || WHITESPACE_PATTERN.test(body)) return undefined;
  const link = ANT_LINK_PREFIX + body;
  return entry === undefined ? { link } : { link, entry };
}

/** Write a source back as the link a person would share. */
export function formatSource(source: AntSource): string {
  return source.entry === undefined ? source.link : `${source.link}#${encodeURI(source.entry)}`;
}

/** A stable key for caching readers and page resources. */
export function sourceKey(source: AntSource): string {
  return source.entry === undefined ? source.link : `${source.link}\n${source.entry}`;
}

/**
 * DataMap bytes written directly as hex: `ant://<hex DataMap>`.
 *
 * This is the extension's compatibility form for a raw private DataMap. The
 * portable form is an `ant://manifest/...` link with an embedded DataMap, which
 * the core parses. Returns the bytes, or `undefined` for any other link.
 */
export function rawDataMapBytes(link: string): Uint8Array | undefined {
  const body = link.slice(ANT_LINK_PREFIX.length);
  if (body.length <= ADDRESS_HEX_LENGTH || body.length % 2 !== 0 || !HEX_PATTERN.test(body)) {
    return undefined;
  }
  const bytes = new Uint8Array(body.length / 2);
  for (let index = 0; index < bytes.length; index += 1) {
    bytes[index] = Number.parseInt(body.slice(index * 2, index * 2 + 2), 16);
  }
  return bytes;
}

export interface StreamUrlOptions {
  /** Serve as an attachment so the browser saves the file. */
  readonly download?: boolean;
}

/** Extension-relative URL the service worker answers with the file's bytes. */
export function streamPath(source: AntSource, options: StreamUrlOptions = {}): string {
  const body = source.link.slice(ANT_LINK_PREFIX.length);
  const query = new URLSearchParams();
  if (source.entry !== undefined) query.set("entry", source.entry);
  if (options.download) query.set("download", "1");
  const search = query.size > 0 ? `?${query}` : "";
  return `${STREAM_PATH_PREFIX}${encodeURIComponent(body)}${search}`;
}

export interface StreamRequest {
  readonly source: AntSource;
  readonly download: boolean;
  /**
   * Set for `/ant/<address>/<path>`: the decoded path inside the website at
   * the address, empty for its root.
   */
  readonly site?: string;
}

/** Read the source back out of a stream URL; `undefined` if it is not one. */
export function parseStreamUrl(url: URL): StreamRequest | undefined {
  if (!url.pathname.startsWith(STREAM_PATH_PREFIX)) return undefined;
  const body = safeDecode(url.pathname.slice(STREAM_PATH_PREFIX.length));
  if (!body) return undefined;
  const site = parseSiteBody(body);
  if (site) {
    return { source: { link: ANT_LINK_PREFIX + site.address }, download: url.searchParams.get("download") === "1", site: site.path };
  }
  const parsed = parseSource(ANT_LINK_PREFIX + body);
  if (!parsed) return undefined;
  // The entry arrives as a query parameter, or, from a typed link, as its fragment.
  const entry = url.searchParams.get("entry") ?? parsed.entry;
  return {
    source: entry === undefined ? { link: parsed.link } : { link: parsed.link, entry },
    download: url.searchParams.get("download") === "1",
  };
}

/**
 * A link body naming a path inside a website, `<address>/<path>`. The path is empty for the site's root.
 */
export function parseSiteBody(body: string): { readonly address: string; readonly path: string } | undefined {
  const match = SITE_BODY_PATTERN.exec(body);
  return match ? { address: match[1]!, path: match[2]! } : undefined;
}

/** Extension-relative URL of the viewer page for a source. */
export function viewerPath(source?: AntSource): string {
  return source ? `/${VIEWER_PAGE}#${formatSource(source)}` : `/${VIEWER_PAGE}`;
}

/** Read the source from the viewer's fragment, which may arrive percent-encoded. */
export function parseViewerHash(hash: string): AntSource | undefined {
  const text = hash.startsWith("#") ? hash.slice(1) : hash;
  return text ? parseSource(text) : undefined;
}

function safeDecode(text: string): string | undefined {
  try {
    return decodeURIComponent(text);
  } catch {
    return undefined;
  }
}
