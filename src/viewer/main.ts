import { formatBytes } from "../shared/format.js";
import { ANT_LINK_PREFIX } from "../shared/constants.js";
import { parseSiteBody, parseSource, parseViewerHash, streamPath, type AntSource } from "../shared/link.js";
import { sitePath } from "../shared/site.js";
import { askBackground } from "../shared/messaging.js";
import type { LinkDescription } from "../shared/protocol.js";

/**
 * The viewer is only for what is not a single file: the page to type a link
 * into, the list of a manifest's files, and an explanation of a link that
 * cannot be opened. A single file opens at its own URL, where the browser shows
 * or downloads it as it would any other file.
 */
const elements = {
  form: byId<HTMLFormElement>("open-form"),
  input: byId<HTMLInputElement>("link-input"),
  error: byId<HTMLElement>("error"),
  errorMessage: byId<HTMLElement>("error-message"),
  entries: byId<HTMLElement>("entries"),
  manifestName: byId<HTMLElement>("manifest-name"),
  entryList: byId<HTMLUListElement>("entry-list"),
  welcome: byId<HTMLElement>("welcome"),
};

elements.form.addEventListener("submit", (event) => {
  event.preventDefault();
  const source = parseSource(elements.input.value);
  if (!source) {
    showError(new Error("Enter an ant:// link, a 64-character hex address, or an ant://manifest/… link."));
    return;
  }
  location.assign(streamPath(source));
});

// Another link typed into the address bar after the viewer's URL.
window.addEventListener("hashchange", () => location.reload());

void show(parseViewerHash(location.hash));

async function show(source: AntSource | undefined): Promise<void> {
  if (!source) {
    if (location.hash.length > 1) {
      elements.input.value = decodeSafely(location.hash.slice(1));
      showError(new Error("This is not an Autonomi link."));
    } else {
      elements.welcome.hidden = false;
      elements.input.focus();
      setState("welcome");
    }
    return;
  }
  elements.input.value = decodeSafely(location.hash.slice(1));
  // A page of a website: the service worker serves it, or says what is wrong.
  const site = parseSiteBody(source.link.slice(ANT_LINK_PREFIX.length));
  if (site) {
    location.replace(sitePath(site.address, site.path));
    return;
  }
  try {
    const description = await askBackground({ type: "describe", link: source.link });
    if (description.kind === "manifest" && source.entry === undefined && description.entries.length !== 1) {
      showManifest(source, description);
      setState("manifest");
      return;
    }
    // One file: replace this page with the file itself.
    location.replace(streamPath(source));
  } catch (error) {
    showError(error);
  }
}

function showManifest(source: AntSource, description: Extract<LinkDescription, { kind: "manifest" }>): void {
  document.title = `${description.name ?? "Manifest"} – Autonomi`;
  elements.manifestName.textContent = description.name ?? "Files in this manifest";
  elements.entryList.replaceChildren(
    ...description.entries.map((entry) => {
      const item = document.createElement("li");
      const link = document.createElement("a");
      link.href = streamPath({ link: source.link, entry: entry.name });
      link.textContent = entry.name;
      item.append(link);
      if (entry.size !== undefined) {
        const size = document.createElement("span");
        size.className = "meta";
        size.textContent = formatBytes(entry.size);
        item.append(size);
      }
      return item;
    }),
  );
  if (description.entries.length === 0) {
    const empty = document.createElement("li");
    empty.textContent = "This manifest lists no files.";
    elements.entryList.append(empty);
  }
  elements.entries.hidden = false;
}

function showError(error: unknown): void {
  elements.errorMessage.textContent = error instanceof Error ? error.message : String(error);
  elements.error.hidden = false;
  setState("error");
}

/** Exposed on the body for styling and automated checks. */
function setState(state: "welcome" | "manifest" | "error"): void {
  document.body.dataset.state = state;
}

function decodeSafely(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

function byId<Element extends HTMLElement>(id: string): Element {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Missing #${id}`);
  return element as Element;
}
