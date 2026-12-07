import { askBackground } from "../shared/messaging.js";
import type { HostStatus } from "../shared/protocol.js";
import { loadSettings, saveSettings } from "../shared/settings.js";

const MEGABYTE = 1024 * 1024;
const STATUS_POLL_MS = 1000;
const PEER_ID_DISPLAY_LENGTH = 8;

const status = byId<HTMLElement>("status");
const statusText = byId<HTMLElement>("status-text");
const pageResources = byId<HTMLInputElement>("page-resources");
const maxSize = byId<HTMLInputElement>("max-size");
const stayConnected = byId<HTMLInputElement>("stay-connected");
const disableCache = byId<HTMLInputElement>("disable-cache");
const bootstrap = byId<HTMLInputElement>("bootstrap");
const saveNetwork = byId<HTMLButtonElement>("save-network");

pageResources.addEventListener("change", () => void saveSettings({ pageResources: pageResources.checked }));
stayConnected.addEventListener("change", () => void saveSettings({ stayConnected: stayConnected.checked }));
disableCache.addEventListener("change", () => void saveSettings({ disableCache: disableCache.checked }));
maxSize.addEventListener("change", () => {
  void saveSettings({ maxPageResourceBytes: Math.round(Number(maxSize.value) * MEGABYTE) }).then(showSettings);
});
saveNetwork.addEventListener("click", () => {
  void saveSettings({ bootstrapMultiaddr: bootstrap.value }).then(showSettings);
});

void loadSettings().then(showSettings);
void pollStatus();

function showSettings(settings: Awaited<ReturnType<typeof loadSettings>>): void {
  pageResources.checked = settings.pageResources;
  stayConnected.checked = settings.stayConnected;
  disableCache.checked = settings.disableCache;
  maxSize.value = String(Math.round(settings.maxPageResourceBytes / MEGABYTE));
  bootstrap.value = settings.bootstrapMultiaddr;
}

async function pollStatus(): Promise<void> {
  try {
    showStatus(await askBackground({ type: "status" }));
  } catch (error) {
    status.dataset.state = "failed";
    statusText.textContent = "Offline";
    status.title = error instanceof Error ? error.message : String(error);
  }
  setTimeout(() => void pollStatus(), STATUS_POLL_MS);
}

function showStatus(value: HostStatus): void {
  status.dataset.state = value.state;
  const labels: Record<HostStatus["state"], string> = {
    idle: "Idle",
    connecting: "Connecting",
    connected: value.network === "mainnet" ? "Mainnet" : "Custom network",
    failed: "Offline",
  };
  statusText.textContent = labels[value.state];
  const peer = value.peerId ? `\nBootstrap peer ${value.peerId.slice(0, PEER_ID_DISPLAY_LENGTH)}…` : "";
  const summary = value.state === "idle" ? "Connects when a file is opened" : `${value.state} to ${value.network}`;
  status.title = `${summary}\n${value.message ?? ""}${peer}\nOpen files: ${value.openFiles}`.replace(/\n+/gu, "\n").trim();
}

function byId<Element extends HTMLElement>(id: string): Element {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Missing #${id}`);
  return element as Element;
}
