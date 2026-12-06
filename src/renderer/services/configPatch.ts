import { ConfigFile, ConfigSetting } from "@/types/config.types";
import { sameValue } from "./formats/common";

/**
 * A "config patch" is the set of settings a pack maker changed from the defaults, as plain JSON that can be
 * shared and applied to another instance (or re-applied after a modpack update).
 */
export interface ConfigPatch {
  format: "mced-config-patch";
  version: 1;
  createdAt: string;
  mods: Record<string, Record<string, Record<string, unknown>>>; // modId -> file -> key -> value
  /**
   * What the pack looked like when the patch was made. Optional (older patches don't have it); the update
   * assistant uses it to tell what changed upstream after a modpack update.
   */
  meta?: PatchMeta;
}

export interface PatchMeta {
  modVersions: Record<string, string>; // modId -> version
  defaults: Record<string, Record<string, Record<string, unknown>>>; // modId -> file -> key -> default at that time
  keys: Record<string, Record<string, string[]>>; // modId -> file -> every setting key in the file
}

interface ModLike {
  modId: string;
  version?: string;
  configFiles?: ConfigFile[];
}

const modified = (s: ConfigSetting) => s.defaultValue !== undefined && !sameValue(s.value, s.defaultValue);

export function buildPatch(mods: ModLike[], now = new Date()): ConfigPatch {
  const out: ConfigPatch["mods"] = {};
  const meta: PatchMeta = { modVersions: {}, defaults: {}, keys: {} };
  for (const mod of mods) {
    if (mod.version) meta.modVersions[mod.modId] = mod.version;
    for (const cfg of mod.configFiles ?? []) {
      meta.keys[mod.modId] ??= {};
      meta.keys[mod.modId][cfg.name] = cfg.settings.map((s) => s.key);
      const changed = cfg.settings.filter(modified);
      if (changed.length === 0) continue;
      out[mod.modId] ??= {};
      out[mod.modId][cfg.name] = Object.fromEntries(changed.map((s) => [s.key, s.value]));
      meta.defaults[mod.modId] ??= {};
      meta.defaults[mod.modId][cfg.name] = Object.fromEntries(changed.map((s) => [s.key, s.defaultValue]));
    }
  }
  return { format: "mced-config-patch", version: 1, createdAt: now.toISOString(), mods: out, meta };
}

export function parsePatch(text: string): ConfigPatch {
  const data = JSON.parse(text);
  if (!data || data.format !== "mced-config-patch" || typeof data.mods !== "object") {
    throw new Error("This is not an MCED config patch");
  }
  if (data.version !== 1) throw new Error(`Unsupported patch version ${data.version}`);
  return data as ConfigPatch;
}

export interface PatchResult {
  /** Config files with the patch applied (copies; originals untouched). */
  changed: ConfigFile[];
  applied: number;
  unchanged: number;
  skipped: { modId: string; file: string; key: string; reason: string }[];
  /** Every value that would change (applying also returns these as edited copies in `changed`). */
  changes: { modId: string; file: string; key: string; from: unknown; to: unknown }[];
}

const norm = (p: string) => p.replace(/\\/g, "/").toLowerCase();

const compatible = (s: ConfigSetting, v: unknown): boolean => {
  if (s.type === "boolean") return typeof v === "boolean";
  if (s.type === "integer" || s.type === "float" || s.type === "number" || s.type === "range") return typeof v === "number";
  if (s.type === "array") return Array.isArray(v);
  return true;
};

export function applyPatch(mods: ModLike[], patch: ConfigPatch): PatchResult {
  const res: PatchResult = { changed: [], applied: 0, unchanged: 0, skipped: [], changes: [] };
  for (const [modId, files] of Object.entries(patch.mods)) {
    const mod = mods.find((m) => m.modId === modId);
    for (const [file, values] of Object.entries(files)) {
      if (!mod) {
        for (const key of Object.keys(values)) res.skipped.push({ modId, file, key, reason: "mod not installed" });
        continue;
      }
      const cfg =
        mod.configFiles?.find((c) => norm(c.name) === norm(file)) ??
        mod.configFiles?.find((c) => norm(c.name).split("/").pop() === norm(file).split("/").pop());
      if (!cfg) {
        for (const key of Object.keys(values)) res.skipped.push({ modId, file, key, reason: "config file not found" });
        continue;
      }
      let touched = false;
      const settings = cfg.settings.map((s) => ({ ...s }));
      for (const [key, value] of Object.entries(values)) {
        const target = settings.find((s) => s.key === key);
        if (!target) res.skipped.push({ modId, file, key, reason: "setting not found" });
        else if (!compatible(target, value)) res.skipped.push({ modId, file, key, reason: `expected a ${target.type}` });
        else if (sameValue(target.value, value)) res.unchanged++;
        else {
          res.changes.push({ modId, file: cfg.name, key, from: target.value, to: value });
          target.value = value as ConfigSetting["value"];
          res.applied++;
          touched = true;
        }
      }
      if (touched) res.changed.push({ ...cfg, settings });
    }
  }
  return res;
}
