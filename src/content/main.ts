import { EMBED_READ_CONCURRENCY, MAX_READ_BYTES } from "../shared/constants.js";
import { resolveContentType } from "../shared/content-type.js";
import { isAntLink, parseSource, sourceKey, type AntSource } from "../shared/link.js";
import { askBackground } from "../shared/messaging.js";
import type { FileInfo, TabDisposition } from "../shared/protocol.js";
import { loadSettings, onSettingsChanged, type Settings } from "../shared/settings.js";
import { rewriteSrcset, srcsetLinks } from "./srcset.js";

/** Element attributes that can name a resource the page loads. */
const RESOURCE_ATTRIBUTES: Readonly<Record<string, readonly string[]>> = {
  IMG: ["src", "srcset"],
  SOURCE: ["src", "srcset"],
  VIDEO: ["src", "poster"],
  AUDIO: ["src"],
  TRACK: ["src"],
  IFRAME: ["src"],
  INPUT: ["src"],
  LINK: ["href"],
};

/** `<link>` relations whose target is a resource rather than a navigation. */
const RESOURCE_LINK_RELATIONS = new Set(["icon", "shortcut", "apple-touch-icon", "stylesheet", "preload", "prefetch"]);

const OBSERVED_ATTRIBUTES = ["src", "srcset", "poster", "href"];

const SELECTOR = Object.entries(RESOURCE_ATTRIBUTES)
  .flatMap(([tag, attributes]) =>
    attributes.map((attribute) =>
      attribute === "srcset" ? `${tag}[srcset*="ant://" i]` : `${tag}[${attribute}^="ant:" i]`,
    ),
  )
  .join(",");

/** Marks progress on the element, so page styles and scripts can follow it. */
const STATE_ATTRIBUTE = "data-ant-state";
const ERROR_ATTRIBUTE = "data-ant-error";

/**
 * Progress of each `ant://` attribute of an element, because one element can
 * have several (`<video src poster>`, `<img src srcset>`).
 */
type AttributeState = { readonly state: "loading" | "loaded" } | { readonly state: "error"; readonly message: string };
const elementStates = new WeakMap<Element, Map<string, AttributeState>>();

/** One object URL per source and page, shared by every element that uses it. */
const objectUrls = new Map<string, Promise<string>>();
/** Undefined until storage answers; elements found earlier wait for it in `objectUrl`. */
let settings: Settings | undefined;
const settingsLoaded = loadSettings().then((loaded) => {
  settings ??= loaded;
  return settings;
});
let observer: MutationObserver | undefined;

start();

function start(): void {
  installLinkHandler();
  // Watch from the first parsed element rather than after settings load.
  observe();
  void settingsLoaded.then((loaded) => {
    if (!loaded.pageResources) stopObserving();
  });
  onSettingsChanged((next) => {
    settings = next;
    if (next.pageResources) observe();
    else stopObserving();
  });
}

function stopObserving(): void {
  observer?.disconnect();
  observer = undefined;
}

function observe(): void {
  if (observer) return;
  observer = new MutationObserver((records) => {
    if (settings && !settings.pageResources) return;
    for (const record of records) {
      if (record.type === "attributes") {
        if (record.target instanceof Element && record.attributeName) {
          processAttribute(record.target, record.attributeName);
        }
        continue;
      }
      for (const node of record.addedNodes) {
        if (node instanceof Element) scan(node);
      }
    }
  });
  observer.observe(document, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: OBSERVED_ATTRIBUTES,
  });
  scan(document);
}

function scan(root: Element | Document): void {
  if (root instanceof Element && root.matches(SELECTOR)) processElement(root);
  for (const element of root.querySelectorAll(SELECTOR)) processElement(element);
}

function processElement(element: Element): void {
  for (const attribute of RESOURCE_ATTRIBUTES[element.tagName] ?? []) processAttribute(element, attribute);
}

function processAttribute(element: Element, attribute: string): void {
  if (settings && !settings.pageResources) return;
  if (!(RESOURCE_ATTRIBUTES[element.tagName] ?? []).includes(attribute)) return;
  const value = element.getAttribute(attribute);
  if (!value) return;
  if (element.tagName === "LINK" && !isResourceLink(element)) return;
  if (element.tagName === "INPUT" && (element as HTMLInputElement).type !== "image") return;
  if (attribute === "srcset") {
    if (srcsetLinks(value).length > 0) void replaceSrcset(element, value);
    else forget(element, attribute);
  } else if (isAntLink(value)) {
    void replaceUrl(element, attribute, value);
  } else {
    forget(element, attribute);
  }
}

async function replaceUrl(element: Element, attribute: string, value: string): Promise<void> {
  const source = parseSource(value);
  if (!source) {
    markFailed(element, attribute, `Not a valid Autonomi link: ${value}`);
    return;
  }
  track(element, attribute, { state: "loading" });
  try {
    if (element.tagName === "IFRAME" && !element.hasAttribute("sandbox")) {
      // A blob URL has the page's origin. Untrusted network documents must not.
      element.setAttribute("sandbox", "");
    }
    const url = await objectUrl(source);
    // The page may have pointed the element elsewhere while this loaded.
    if (element.getAttribute(attribute) !== value) return;
    track(element, attribute, { state: "loaded" });
    element.setAttribute(attribute, url);
    reloadMedia(element);
  } catch (error) {
    if (element.getAttribute(attribute) === value) markFailed(element, attribute, error);
  }
}

async function replaceSrcset(element: Element, value: string): Promise<void> {
  track(element, "srcset", { state: "loading" });
  try {
    const replacements = new Map<string, string>();
    await Promise.all(
      srcsetLinks(value).map(async (link) => {
        const source = parseSource(link);
        if (!source) throw new Error(`Not a valid Autonomi link: ${link}`);
        replacements.set(link, await objectUrl(source));
      }),
    );
    if (element.getAttribute("srcset") !== value) return;
    track(element, "srcset", { state: "loaded" });
    element.setAttribute("srcset", rewriteSrcset(value, replacements));
    reloadMedia(element);
  } catch (error) {
    if (element.getAttribute("srcset") === value) markFailed(element, "srcset", error);
  }
}

/** A `<source>` change needs an explicit `load()` on its media element. */
function reloadMedia(element: Element): void {
  if (element.tagName !== "SOURCE") return;
  const media = element.parentElement;
  if (media instanceof HTMLMediaElement && (media.networkState === HTMLMediaElement.NETWORK_NO_SOURCE || media.error)) {
    media.load();
  }
}

function markFailed(element: Element, attribute: string, error: unknown): void {
  const message = error instanceof Error ? error.message : String(error);
  track(element, attribute, { state: "error", message });
  console.warn("[ant://]", message, element);
}

function track(element: Element, attribute: string, state: AttributeState): void {
  let states = elementStates.get(element);
  if (!states) elementStates.set(element, (states = new Map()));
  states.set(attribute, state);
  showState(element, states);
}

/**
 * The attribute no longer holds an `ant://` link: either this script replaced
 * it, or the page pointed it elsewhere. A loaded attribute keeps the element's
 * state; one the page abandoned stops counting.
 */
function forget(element: Element, attribute: string): void {
  const states = elementStates.get(element);
  const previous = states?.get(attribute);
  if (!states || !previous) return;
  states.delete(attribute);
  if (states.size > 0) showState(element, states);
  else if (previous.state !== "loaded") {
    element.removeAttribute(STATE_ATTRIBUTE);
    element.removeAttribute(ERROR_ATTRIBUTE);
  }
}

/** Loading while any attribute loads; otherwise failed if any failed; otherwise loaded. */
function showState(element: Element, states: ReadonlyMap<string, AttributeState>): void {
  const all = [...states.values()];
  const failure = all.find((entry) => entry.state === "error");
  const state = all.some((entry) => entry.state === "loading") ? "loading" : failure ? "error" : "loaded";
  element.setAttribute(STATE_ATTRIBUTE, state);
  if (failure?.state === "error") element.setAttribute(ERROR_ATTRIBUTE, failure.message);
  else element.removeAttribute(ERROR_ATTRIBUTE);
}

function isResourceLink(element: Element): boolean {
  const relations = (element.getAttribute("rel") ?? "").toLowerCase().split(/\s+/u);
  return relations.some((relation) => RESOURCE_LINK_RELATIONS.has(relation));
}

function objectUrl(source: AntSource): Promise<string> {
  const key = sourceKey(source);
  let url = objectUrls.get(key);
  if (!url) {
    url = fetchWhole(source).then((blob) => URL.createObjectURL(blob));
    url.catch(() => objectUrls.delete(key));
    objectUrls.set(key, url);
  }
  return url;
}

/** Fetch a file as a Blob through the extension's shared network client. */
async function fetchWhole(source: AntSource): Promise<Blob> {
  const current = await settingsLoaded;
  if (!current.pageResources) throw new Error("Loading ant:// resources in pages is turned off");
  // The type comes from the first bytes read below, so do not wait for it here.
  const info: FileInfo = await askBackground({ type: "open", source, detectType: false });
  const limit = (settings ?? current).maxPageResourceBytes;
  if (info.size > limit) {
    throw new Error(
      `${info.name} is ${info.size} bytes, above the page-resource limit of ${limit} bytes; link to it instead, and it streams`,
    );
  }
  const parts: Uint8Array[] = [];
  const offsets: number[] = [];
  for (let offset = 0; offset < info.size; offset += MAX_READ_BYTES) offsets.push(offset);
  let next = 0;
  const worker = async () => {
    while (next < offsets.length) {
      const index = next;
      next += 1;
      const start = offsets[index]!;
      const length = Math.min(MAX_READ_BYTES, info.size - start);
      parts[index] = await askBackground({ type: "read", source, start, length, background: true });
    }
  };
  await Promise.all(Array.from({ length: Math.min(EMBED_READ_CONCURRENCY, offsets.length) }, worker));
  const contentType = resolveContentType(info.contentType, info.name, parts[0] ?? new Uint8Array(0));
  return new Blob(parts as BlobPart[], { type: contentType });
}

/**
 * Open `ant://` links in the viewer. The browser cannot navigate to an unknown
 * scheme, so clicks on such links are taken over before it tries.
 */
function installLinkHandler(): void {
  const handle = (event: MouseEvent) => {
    if (event.defaultPrevented || (event.type === "click" && event.button !== 0)) return;
    if (event.type === "auxclick" && event.button !== 1) return;
    const anchor = event
      .composedPath()
      .find((target): target is HTMLAnchorElement | SVGAElement => target instanceof HTMLAnchorElement || target instanceof SVGAElement);
    const href = anchor && hrefOf(anchor);
    if (!href || !isAntLink(href)) return;
    const source = parseSource(href);
    if (!source) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    void askBackground({ type: "open-link", source, disposition: dispositionFor(event, anchor) });
  };
  window.addEventListener("click", handle, true);
  window.addEventListener("auxclick", handle, true);
}

function hrefOf(anchor: HTMLAnchorElement | SVGAElement): string | null {
  return anchor.getAttribute("href") ?? anchor.getAttribute("xlink:href");
}

function dispositionFor(event: MouseEvent, anchor: Element): TabDisposition {
  if (event.button === 1 || event.metaKey || event.ctrlKey) return event.shiftKey ? "foreground" : "background";
  if (event.shiftKey || anchor.getAttribute("target") === "_blank") return "foreground";
  return "current";
}
