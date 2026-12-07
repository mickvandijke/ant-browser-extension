const MEBIBYTE = 1024 * 1024;

export interface Settings {
  /** Replace `ant://` sources in web pages (`<img>`, `<video>`, ...) with their content. */
  readonly pageResources: boolean;
  /** Largest file fetched whole for a page resource; larger ones open in the viewer instead. */
  readonly maxPageResourceBytes: number;
  /** Optional trusted WebRTC Direct multiaddress of a custom network; empty means mainnet. */
  readonly bootstrapMultiaddr: string;
  /**
   * Connect when the browser starts and stay connected. A client that has just
   * connected is still reaching the rest of the network, and its first lookups
   * take seconds longer than they do a few seconds later.
   */
  readonly stayConnected: boolean;
  /**
   * For testing: close each file shortly after its last read rather than
   * keeping it open for reuse, so opening it again fetches it again.
   */
  readonly disableCache: boolean;
}

export const DEFAULT_SETTINGS: Settings = Object.freeze({
  pageResources: true,
  maxPageResourceBytes: 256 * MEBIBYTE,
  bootstrapMultiaddr: "",
  stayConnected: true,
  disableCache: false,
});

export const MIN_PAGE_RESOURCE_BYTES = MEBIBYTE;
export const MAX_PAGE_RESOURCE_BYTES = 2048 * MEBIBYTE;

const SETTINGS_KEY = "settings";

export async function loadSettings(): Promise<Settings> {
  const stored = (await chrome.storage.local.get(SETTINGS_KEY))[SETTINGS_KEY] as Partial<Settings> | undefined;
  return normalizeSettings(stored);
}

export async function saveSettings(update: Partial<Settings>): Promise<Settings> {
  const next = normalizeSettings({ ...(await loadSettings()), ...update });
  await chrome.storage.local.set({ [SETTINGS_KEY]: next });
  return next;
}

/** Call `listener` with the new settings whenever they change in any context. */
export function onSettingsChanged(listener: (settings: Settings, previous: Settings) => void): void {
  chrome.storage.onChanged.addListener((changes, area) => {
    const change = changes[SETTINGS_KEY];
    if (area !== "local" || !change) return;
    listener(normalizeSettings(change.newValue as Partial<Settings>), normalizeSettings(change.oldValue as Partial<Settings>));
  });
}

export function normalizeSettings(value: Partial<Settings> | undefined): Settings {
  const maxBytes = Number(value?.maxPageResourceBytes);
  return {
    pageResources: typeof value?.pageResources === "boolean" ? value.pageResources : DEFAULT_SETTINGS.pageResources,
    maxPageResourceBytes: Number.isSafeInteger(maxBytes)
      ? Math.min(MAX_PAGE_RESOURCE_BYTES, Math.max(MIN_PAGE_RESOURCE_BYTES, maxBytes))
      : DEFAULT_SETTINGS.maxPageResourceBytes,
    bootstrapMultiaddr:
      typeof value?.bootstrapMultiaddr === "string" ? value.bootstrapMultiaddr.trim() : DEFAULT_SETTINGS.bootstrapMultiaddr,
    stayConnected: typeof value?.stayConnected === "boolean" ? value.stayConnected : DEFAULT_SETTINGS.stayConnected,
    disableCache: typeof value?.disableCache === "boolean" ? value.disableCache : DEFAULT_SETTINGS.disableCache,
  };
}
