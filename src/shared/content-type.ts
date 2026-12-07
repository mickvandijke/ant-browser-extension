/** Generic types that say nothing about how to display a file. */
const UNINFORMATIVE_TYPES = new Set(["", "application/octet-stream", "binary/octet-stream"]);

const TYPES_BY_EXTENSION: Readonly<Record<string, string>> = {
  apng: "image/apng",
  avif: "image/avif",
  bmp: "image/bmp",
  gif: "image/gif",
  ico: "image/x-icon",
  jpeg: "image/jpeg",
  jpg: "image/jpeg",
  png: "image/png",
  svg: "image/svg+xml",
  webp: "image/webp",
  m4v: "video/mp4",
  mov: "video/quicktime",
  mp4: "video/mp4",
  mkv: "video/x-matroska",
  ogv: "video/ogg",
  webm: "video/webm",
  aac: "audio/aac",
  flac: "audio/flac",
  m4a: "audio/mp4",
  mp3: "audio/mpeg",
  oga: "audio/ogg",
  ogg: "audio/ogg",
  opus: "audio/opus",
  wav: "audio/wav",
  pdf: "application/pdf",
  css: "text/css",
  csv: "text/csv",
  htm: "text/html",
  html: "text/html",
  js: "text/javascript",
  json: "application/json",
  md: "text/markdown",
  mjs: "text/javascript",
  txt: "text/plain",
  xml: "application/xml",
  yaml: "application/yaml",
  yml: "application/yaml",
  zip: "application/zip",
  gz: "application/gzip",
  tar: "application/x-tar",
  wasm: "application/wasm",
  woff: "font/woff",
  woff2: "font/woff2",
};

interface Signature {
  readonly offset: number;
  readonly bytes: readonly (number | null)[];
  readonly type: string;
}

/** `null` matches any byte. Ordered so longer, more specific signatures win. */
const SIGNATURES: readonly Signature[] = [
  { offset: 0, bytes: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], type: "image/png" },
  { offset: 0, bytes: [0xff, 0xd8, 0xff], type: "image/jpeg" },
  { offset: 0, bytes: ascii("GIF8"), type: "image/gif" },
  { offset: 0, bytes: [...ascii("RIFF"), null, null, null, null, ...ascii("WEBP")], type: "image/webp" },
  { offset: 0, bytes: [...ascii("RIFF"), null, null, null, null, ...ascii("WAVE")], type: "audio/wav" },
  { offset: 0, bytes: [...ascii("RIFF"), null, null, null, null, ...ascii("AVI ")], type: "video/x-msvideo" },
  { offset: 4, bytes: ascii("ftypavif"), type: "image/avif" },
  { offset: 4, bytes: ascii("ftypqt"), type: "video/quicktime" },
  { offset: 4, bytes: ascii("ftypM4A"), type: "audio/mp4" },
  { offset: 4, bytes: ascii("ftyp"), type: "video/mp4" },
  { offset: 0, bytes: [0x1a, 0x45, 0xdf, 0xa3], type: "video/webm" },
  { offset: 0, bytes: ascii("OggS"), type: "audio/ogg" },
  { offset: 0, bytes: ascii("fLaC"), type: "audio/flac" },
  { offset: 0, bytes: ascii("ID3"), type: "audio/mpeg" },
  { offset: 0, bytes: [0xff, 0xfb], type: "audio/mpeg" },
  { offset: 0, bytes: ascii("%PDF-"), type: "application/pdf" },
  { offset: 0, bytes: [0x50, 0x4b, 0x03, 0x04], type: "application/zip" },
  { offset: 0, bytes: [0x1f, 0x8b], type: "application/gzip" },
  { offset: 0, bytes: [0x00, 0x61, 0x73, 0x6d], type: "application/wasm" },
  { offset: 0, bytes: ascii("BM"), type: "image/bmp" },
  { offset: 0, bytes: [0x00, 0x00, 0x01, 0x00], type: "image/x-icon" },
  { offset: 0, bytes: ascii("wOF2"), type: "font/woff2" },
  { offset: 0, bytes: ascii("wOFF"), type: "font/woff" },
];

/** Bytes of control characters that never appear in text, apart from tab, newline, form feed, and carriage return. */
const BINARY_CONTROL_BYTES = new Set([...Array(32).keys()].filter((byte) => ![9, 10, 12, 13].includes(byte)));

/**
 * Decide a file's content type from what the core reported, its name, and its
 * first bytes, in that order of preference. A specific declared type wins.
 */
export function resolveContentType(declared: string, name: string, head: Uint8Array): string {
  const normalized = declared.trim().toLowerCase();
  if (!UNINFORMATIVE_TYPES.has(normalized)) return normalized;
  return typeFromName(name) ?? sniffContentType(head) ?? "application/octet-stream";
}

/**
 * A file name that says what the file is. The SDK names a file opened by its
 * address `public-file-<address>.bin`; a file of a detected type gets that
 * type's extension instead, so it saves as, say, `.jpg`.
 */
export function displayFileName(name: string, contentType: string): string {
  const extension = extensionForType(contentType);
  if (!extension || typeFromName(name) === contentType.toLowerCase()) return name;
  const generic = /\.bin$/iu.test(name) ? name.slice(0, -".bin".length) : undefined;
  return generic === undefined ? name : `${generic}.${extension}`;
}

/** The usual extension where a type has several. */
const PREFERRED_EXTENSIONS: Readonly<Record<string, string>> = {
  "image/jpeg": "jpg",
  "video/mp4": "mp4",
  "audio/mp4": "m4a",
  "audio/ogg": "ogg",
  "text/html": "html",
  "text/javascript": "js",
  "application/yaml": "yaml",
};

/** The extension a file of this type usually has, if the table knows one. */
export function extensionForType(contentType: string): string | undefined {
  const type = contentType.split(";")[0]!.trim().toLowerCase();
  return PREFERRED_EXTENSIONS[type] ?? Object.entries(TYPES_BY_EXTENSION).find(([, candidate]) => candidate === type)?.[0];
}

export function typeFromName(name: string): string | undefined {
  const dot = name.lastIndexOf(".");
  if (dot < 0 || dot === name.length - 1) return undefined;
  return TYPES_BY_EXTENSION[name.slice(dot + 1).toLowerCase()];
}

/** Identify common formats by their magic numbers, then fall back to text detection. */
export function sniffContentType(head: Uint8Array): string | undefined {
  for (const signature of SIGNATURES) {
    if (matches(head, signature)) return signature.type;
  }
  return sniffText(head);
}

function sniffText(head: Uint8Array): string | undefined {
  if (head.length === 0) return undefined;
  if (head.some((byte) => BINARY_CONTROL_BYTES.has(byte))) return undefined;
  let text: string;
  try {
    // A multi-byte character may be cut at the end of the sample.
    text = new TextDecoder("utf-8", { fatal: true }).decode(trimPartialUtf8(head));
  } catch {
    return undefined;
  }
  const start = text.trimStart().slice(0, 256).toLowerCase();
  if (start.startsWith("<svg") || (start.startsWith("<?xml") && start.includes("<svg"))) return "image/svg+xml";
  if (start.startsWith("<!doctype html") || start.startsWith("<html")) return "text/html";
  if (start.startsWith("<?xml")) return "application/xml";
  if (start.startsWith("{") || start.startsWith("[")) return looksLikeJson(text) ? "application/json" : "text/plain";
  return "text/plain";
}

function looksLikeJson(text: string): boolean {
  try {
    JSON.parse(text);
    return true;
  } catch {
    // A truncated sample of a large JSON document still reads as JSON.
    return /^\s*[[{]\s*["[{\d\-tfn\]}]/u.test(text);
  }
}

function trimPartialUtf8(bytes: Uint8Array): Uint8Array {
  let end = bytes.length;
  let continuation = 0;
  while (end > 0 && continuation < 3 && (bytes[end - 1]! & 0b1100_0000) === 0b1000_0000) {
    end -= 1;
    continuation += 1;
  }
  if (end === 0) return bytes;
  const lead = bytes[end - 1]!;
  const expected = lead >= 0b1111_0000 ? 3 : lead >= 0b1110_0000 ? 2 : lead >= 0b1100_0000 ? 1 : 0;
  return expected > continuation ? bytes.subarray(0, end - 1) : bytes;
}

function matches(head: Uint8Array, signature: Signature): boolean {
  if (head.length < signature.offset + signature.bytes.length) return false;
  return signature.bytes.every((byte, index) => byte === null || head[signature.offset + index] === byte);
}

function ascii(text: string): number[] {
  return [...text].map((character) => character.charCodeAt(0));
}

/** The broad way a viewer can present a content type. */
export type PreviewKind = "image" | "video" | "audio" | "pdf" | "text" | "none";

export function previewKind(contentType: string): PreviewKind {
  const type = contentType.toLowerCase();
  if (type.startsWith("image/")) return "image";
  if (type.startsWith("video/")) return "video";
  if (type.startsWith("audio/")) return "audio";
  if (type === "application/pdf") return "pdf";
  if (isTextual(type)) return "text";
  return "none";
}

export function isTextual(contentType: string): boolean {
  const type = contentType.toLowerCase();
  return (
    type.startsWith("text/") ||
    type === "application/json" ||
    type === "application/xml" ||
    type === "application/yaml" ||
    type.endsWith("+json") ||
    type.endsWith("+xml")
  );
}

/**
 * Content types a browser would run script from when navigated to. Files from
 * the network are untrusted, and the viewer is an extension origin, so these
 * are never served as documents.
 */
export function isActiveDocumentType(contentType: string): boolean {
  const type = contentType.toLowerCase();
  return (
    type.includes("html") ||
    type.includes("xml") ||
    type.includes("javascript") ||
    type.includes("ecmascript")
  );
}
