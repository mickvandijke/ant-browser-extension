/** An inclusive byte range resolved against a file's size. */
export interface ByteRange {
  readonly start: number;
  readonly end: number;
  /** False when the request had no Range header and gets the whole file. */
  readonly partial: boolean;
}

const RANGE_PATTERN = /^bytes=(\d*)-(\d*)$/u;

/**
 * Resolve a single-range HTTP `Range` header against a file size.
 *
 * Returns `undefined` when the range cannot be satisfied (answer 416). A
 * missing header selects the whole file. Multiple ranges are not supported,
 * which is allowed: a server may answer them as unsatisfiable.
 */
export function parseRange(header: string | null, size: number): ByteRange | undefined {
  if (size <= 0) return header ? undefined : { start: 0, end: -1, partial: false };
  if (!header) return { start: 0, end: size - 1, partial: false };
  const match = RANGE_PATTERN.exec(header.trim());
  if (!match || (!match[1] && !match[2])) return undefined;
  if (!match[1]) {
    const suffixLength = Number(match[2]);
    if (!Number.isSafeInteger(suffixLength) || suffixLength <= 0) return undefined;
    return { start: Math.max(0, size - suffixLength), end: size - 1, partial: true };
  }
  const start = Number(match[1]);
  const requestedEnd = match[2] ? Number(match[2]) : size - 1;
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(requestedEnd)) return undefined;
  if (start >= size || requestedEnd < start) return undefined;
  return { start, end: Math.min(requestedEnd, size - 1), partial: true };
}
