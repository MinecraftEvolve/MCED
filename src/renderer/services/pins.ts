/**
 * Pinned (starred) settings.
 *
 * With an instance open the pins live in `<instance>/.mced/pins.json`, so a team that shares the pack folder
 * (git, a synced drive, a zip) shares the pin list too. Without one - or if the file can't be written - they
 * fall back to localStorage on this machine. Reads are synchronous against an in-memory copy that
 * `initPins` fills when an instance is opened.
 */
const LOCAL_KEY = "mced:pins:v1";

export type PinMap = Record<string, string[]>;

/** Stable, diff-friendly JSON: mods and keys sorted, empty mods dropped. */
export function serializePins(pins: PinMap): string {
  const out: PinMap = {};
  for (const mod of Object.keys(pins).sort()) {
    const keys = [...new Set(pins[mod])].sort();
    if (keys.length) out[mod] = keys;
  }
  return JSON.stringify({ version: 1, pins: out }, null, 2) + "\n";
}

export function parsePins(text: string): PinMap {
  const data = JSON.parse(text);
  const src = data && typeof data.pins === "object" && data.pins ? data.pins : {};
  const out: PinMap = {};
  for (const [mod, keys] of Object.entries(src)) {
    if (Array.isArray(keys)) out[mod] = keys.filter((k): k is string => typeof k === "string");
  }
  return out;
}

function loadLocal(): PinMap {
  try {
    return JSON.parse(globalThis.localStorage?.getItem(LOCAL_KEY) ?? "{}");
  } catch {
    return {};
  }
}

function saveLocal(pins: PinMap) {
  try {
    globalThis.localStorage?.setItem(LOCAL_KEY, JSON.stringify(pins));
  } catch {
    /* best effort */
  }
}

let cache: PinMap | null = null;
let sharedFile: string | null = null;
let writeTimer: ReturnType<typeof setTimeout> | undefined;

export const sharedPinsPath = (instancePath: string) => `${instancePath.replace(/[\\/]+$/, "")}/.mced/pins.json`;

type FileApi = {
  readFile: (p: string) => Promise<{ success: boolean; content?: string }>;
  writeFile: (p: string, c: string) => Promise<{ success: boolean }>;
};

const api = (): FileApi | undefined => (globalThis as { window?: { api?: FileApi } }).window?.api;

/** Load the instance's shared pin list (falls back to this machine's pins when the instance has none yet). */
export async function initPins(instancePath: string | undefined): Promise<void> {
  sharedFile = instancePath ? sharedPinsPath(instancePath) : null;
  cache = null;
  if (!sharedFile || !api()) return;
  try {
    const res = await api()!.readFile(sharedFile);
    if (res.success && typeof res.content === "string") cache = parsePins(res.content);
  } catch {
    /* unreadable: fall back to local pins */
  }
}

function all(): PinMap {
  return (cache ??= loadLocal());
}

function persist() {
  const snapshot = all();
  saveLocal(snapshot);
  if (!sharedFile || !api()) return;
  const target = sharedFile;
  clearTimeout(writeTimer);
  writeTimer = setTimeout(() => {
    api()!.writeFile(target, serializePins(snapshot)).catch(() => undefined);
  }, 300);
}

export function getPins(modId: string): Set<string> {
  return new Set(all()[modId] ?? []);
}

/** Toggles a pin and returns the new pinned state. */
export function togglePin(modId: string, key: string): boolean {
  const pins = all();
  const set = new Set(pins[modId] ?? []);
  const nowPinned = !set.delete(key);
  if (nowPinned) set.add(key);
  if (set.size) pins[modId] = [...set];
  else delete pins[modId];
  persist();
  return nowPinned;
}

/** For tests. */
export function resetPinsCache(): void {
  cache = null;
  sharedFile = null;
  clearTimeout(writeTimer);
}
