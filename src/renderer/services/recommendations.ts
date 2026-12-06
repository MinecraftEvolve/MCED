import { ConfigFile, ConfigSetting } from "@/types/config.types";
import { sameValue } from "./formats/common";
import { ConfigPatch } from "./configPatch";

/**
 * Recommended settings: values a pack maker wants for this pack, stored in `<instance>/.mced/recommendations.json`
 * so they travel with the instance. The editor offers them per mod as one-click suggestions.
 */
export interface Recommendation {
  /** Config file name or path (as shown in the editor); omit to match the key in any file of the mod. */
  file?: string;
  key: string;
  value: unknown;
  reason?: string;
}

export type RecommendationMap = Record<string, Recommendation[]>; // modId -> recommendations

export const recommendationsPath = (instancePath: string) =>
  `${instancePath.replace(/[\\/]+$/, "")}/.mced/recommendations.json`;

export function parseRecommendations(text: string): RecommendationMap {
  const data = JSON.parse(text);
  const src = data && typeof data.mods === "object" && data.mods ? data.mods : null;
  if (!src) throw new Error("Not a recommendations file (expected a \"mods\" object)");
  const out: RecommendationMap = {};
  for (const [modId, list] of Object.entries(src)) {
    if (!Array.isArray(list)) continue;
    const valid = list.filter(
      (r): r is Recommendation => !!r && typeof r === "object" && typeof (r as Recommendation).key === "string" && "value" in r
    );
    if (valid.length) out[modId] = valid.map((r) => ({ file: r.file, key: r.key, value: r.value, reason: r.reason }));
  }
  return out;
}

export function serializeRecommendations(map: RecommendationMap): string {
  const mods: RecommendationMap = {};
  for (const modId of Object.keys(map).sort()) {
    if (!map[modId].length) continue;
    mods[modId] = [...map[modId]]
      .sort((a, b) => (a.file ?? "").localeCompare(b.file ?? "") || a.key.localeCompare(b.key))
      .map((r) => JSON.parse(JSON.stringify(r)));
  }
  return JSON.stringify({ version: 1, mods }, null, 2) + "\n";
}

/** Add or replace recommendations for one mod (same file + key replaces). */
export function upsertRecommendations(map: RecommendationMap, modId: string, items: Recommendation[]): RecommendationMap {
  const next: RecommendationMap = { ...map };
  const kept = (next[modId] ?? []).filter((r) => !items.some((i) => i.key === r.key && (i.file ?? "") === (r.file ?? "")));
  next[modId] = [...kept, ...items];
  return next;
}

export interface Suggestion {
  path: string;
  configName: string;
  key: string;
  label: string;
  current: unknown;
  value: unknown;
  reason?: string;
}

const norm = (p: string) => p.replace(/\\/g, "/").toLowerCase();

const compatible = (s: ConfigSetting, v: unknown): boolean => {
  if (s.type === "boolean") return typeof v === "boolean";
  if (["integer", "float", "number", "range"].includes(s.type)) return typeof v === "number";
  if (s.type === "array") return Array.isArray(v);
  return true;
};

/** Recommendations that would actually change something in the mod's loaded config files. */
export function suggestionsFor(configs: ConfigFile[], recs: Recommendation[] | undefined): Suggestion[] {
  const out: Suggestion[] = [];
  for (const r of recs ?? []) {
    for (const cfg of configs) {
      if (r.file) {
        const want = norm(r.file);
        const have = norm(cfg.name);
        if (have !== want && have.split("/").pop() !== want.split("/").pop()) continue;
      }
      const s = cfg.settings.find((x) => x.key === r.key);
      if (!s || !compatible(s, r.value) || sameValue(s.value, r.value)) continue;
      out.push({
        path: cfg.path,
        configName: cfg.name,
        key: s.key,
        label: s.label ?? s.key,
        current: s.value,
        value: r.value,
        reason: r.reason,
      });
    }
  }
  return out;
}

/** Remove one recommendation (by file + key) from a mod; drops the mod when it has none left. */
export function removeRecommendation(map: RecommendationMap, modId: string, file: string | undefined, key: string): RecommendationMap {
  const next: RecommendationMap = { ...map };
  const left = (next[modId] ?? []).filter((r) => !(r.key === key && (r.file ?? "") === (file ?? "")));
  if (left.length) next[modId] = left;
  else delete next[modId];
  return next;
}

interface ModWithFiles {
  modId: string;
  configFiles?: ConfigFile[];
}

/**
 * Turn the pack's recommendations into a config patch for the mods as they are now, so they can be applied pack-wide.
 * A recommendation without a file is expanded to every file of the mod that has that key.
 */
export function recommendationsToPatch(map: RecommendationMap, mods: ModWithFiles[], now = new Date()): ConfigPatch {
  const out: ConfigPatch["mods"] = {};
  for (const [modId, recs] of Object.entries(map)) {
    const mod = mods.find((m) => m.modId === modId);
    for (const r of recs) {
      const files = r.file ? [r.file] : (mod?.configFiles ?? []).filter((c) => c.settings.some((s) => s.key === r.key)).map((c) => c.name);
      for (const f of files) {
        out[modId] ??= {};
        out[modId][f] ??= {};
        out[modId][f][r.key] = r.value;
      }
    }
  }
  return { format: "mced-config-patch", version: 1, createdAt: now.toISOString(), mods: out };
}
