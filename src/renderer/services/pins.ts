/** Pinned (starred) settings, remembered per mod on this machine. */
const KEY = "mced:pins:v1";

function load(): Record<string, string[]> {
  try {
    return JSON.parse(globalThis.localStorage?.getItem(KEY) ?? "{}");
  } catch {
    return {};
  }
}

export function getPins(modId: string): Set<string> {
  return new Set(load()[modId] ?? []);
}

/** Toggles a pin and returns the new pinned state. */
export function togglePin(modId: string, key: string): boolean {
  const all = load();
  const set = new Set(all[modId] ?? []);
  const nowPinned = !set.delete(key);
  if (nowPinned) set.add(key);
  if (set.size) all[modId] = [...set];
  else delete all[modId];
  try {
    globalThis.localStorage?.setItem(KEY, JSON.stringify(all));
  } catch {
    /* best effort */
  }
  return nowPinned;
}
