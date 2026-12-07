import { isAntLink } from "../shared/link.js";

/**
 * Split a `srcset` into candidates of a URL and an optional descriptor.
 * Candidates are comma-separated; Autonomi links contain no commas or spaces.
 */
function candidates(srcset: string): { url: string; descriptor: string }[] {
  return srcset
    .split(",")
    .map((candidate) => candidate.trim())
    .filter(Boolean)
    .map((candidate) => {
      const [url = "", ...descriptor] = candidate.split(/\s+/u);
      return { url, descriptor: descriptor.join(" ") };
    });
}

/** The `ant://` URLs a `srcset` names. */
export function srcsetLinks(srcset: string): string[] {
  return [...new Set(candidates(srcset).map(({ url }) => url).filter(isAntLink))];
}

/** Replace URLs in a `srcset`, keeping descriptors. */
export function rewriteSrcset(srcset: string, replacements: ReadonlyMap<string, string>): string {
  return candidates(srcset)
    .map(({ url, descriptor }) => [replacements.get(url) ?? url, descriptor].filter(Boolean).join(" "))
    .join(", ");
}
