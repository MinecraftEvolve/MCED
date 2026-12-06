import { ConfigFile } from "@/types/config.types";
import { sameValue } from "@/services/formats/common";

export interface PendingChange {
  file: string;
  path: string;
  key: string;
  before: unknown;
  after: unknown;
  /** A value edit, or a note added / removed on the setting. */
  kind?: "value" | "note";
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
        out.push({ file: cfg.name, path: cfg.path, key: s.key, before: before.get(s.key), after: s.value, kind: "value" });
      }
      // notes added or removed since the saved state
      const baseNotes = new Map((base.settings.find((b) => b.key === s.key)?.userComments ?? []).map((c) => [c.id, c.text] as const));
      const nowNotes = new Map((s.userComments ?? []).map((c) => [c.id, c.text] as const));
      for (const [id, text] of nowNotes) {
        if (!baseNotes.has(id)) out.push({ file: cfg.name, path: cfg.path, key: s.key, before: "(no note)", after: text, kind: "note" });
      }
      for (const [id, text] of baseNotes) {
        if (!nowNotes.has(id)) out.push({ file: cfg.name, path: cfg.path, key: s.key, before: text, after: "(note removed)", kind: "note" });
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
