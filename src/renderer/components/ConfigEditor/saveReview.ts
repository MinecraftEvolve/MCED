import { ConfigFile } from "@/types/config.types";
import { sameValue } from "@/services/formats/common";

export interface PendingChange {
  file: string;
  path: string;
  key: string;
  before: unknown;
  after: unknown;
}

/** Everything that differs between the saved state and the edited state, across all open files. */
export function pendingChanges(original: ConfigFile[], current: ConfigFile[]): PendingChange[] {
  const out: PendingChange[] = [];
  const byPath = new Map(original.map((c) => [c.path, c] as const));
  for (const cfg of current) {
    const base = byPath.get(cfg.path);
    if (!base) continue;
    const before = new Map(base.settings.map((s) => [s.key, s.value] as const));
    for (const s of cfg.settings) {
      if (before.has(s.key) && !sameValue(before.get(s.key), s.value)) {
        out.push({ file: cfg.name, path: cfg.path, key: s.key, before: before.get(s.key), after: s.value });
      }
    }
  }
  return out;
}

/** Files that have edits (what a "save" should write). */
export function dirtyPaths(original: ConfigFile[], current: ConfigFile[]): Set<string> {
  const dirty = new Set(pendingChanges(original, current).map((c) => c.path));
  // note edits (user comments) also make a file dirty
  const byPath = new Map(original.map((c) => [c.path, c] as const));
  for (const cfg of current) {
    const base = byPath.get(cfg.path);
    if (!base) continue;
    const notes = (c: ConfigFile) => JSON.stringify(c.settings.map((s) => [s.key, s.userComments ?? []]));
    if (notes(base) !== notes(cfg)) dirty.add(cfg.path);
  }
  return dirty;
}
