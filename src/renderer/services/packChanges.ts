import { ConfigFile } from "@/types/config.types";
import { sameValue } from "./formats/common";
import { Recommendation, RecommendationMap, upsertRecommendations } from "./recommendations";

interface ModLike {
  modId: string;
  name?: string;
  configFiles?: ConfigFile[];
}

export interface PackChange {
  modId: string;
  modName: string;
  file: string;
  key: string;
  label: string;
  value: unknown;
  defaultValue: unknown;
  /** Your own notes on the setting (the "why"). */
  notes?: string[];
}

/** Every setting in the pack whose value differs from its known default. */
export function collectChanges(mods: ModLike[]): PackChange[] {
  const out: PackChange[] = [];
  for (const mod of mods) {
    for (const cfg of mod.configFiles ?? []) {
      for (const s of cfg.settings) {
        if (s.defaultValue === undefined || sameValue(s.value, s.defaultValue)) continue;
        out.push({
          modId: mod.modId,
          modName: mod.name ?? mod.modId,
          file: cfg.name,
          key: s.key,
          label: s.label ?? s.key,
          value: s.value,
          defaultValue: s.defaultValue,
          notes: s.userComments?.map((c) => c.text).filter(Boolean),
        });
      }
    }
  }
  return out.sort((a, b) => a.modName.localeCompare(b.modName) || a.file.localeCompare(b.file) || a.key.localeCompare(b.key));
}

const show = (v: unknown) => (typeof v === "string" ? v : JSON.stringify(v));
const cell = (v: unknown) => show(v).replace(/\\/g, "\\\\").replace(/\|/g, "\\|").replace(/\n/g, " ");

/** Markdown changelog of the pack's configuration, grouped by mod and file. */
export function changesMarkdown(changes: PackChange[], title = "Configuration changes"): string {
  if (changes.length === 0) return `# ${title}\n\nNothing differs from the defaults.\n`;
  const lines = [`# ${title}`, "", `${changes.length} setting${changes.length === 1 ? "" : "s"} differ from the defaults.`, ""];
  const withNotes = changes.some((c) => c.notes?.length);
  let mod = "";
  let file = "";
  for (const c of changes) {
    if (c.modName !== mod) {
      mod = c.modName;
      file = "";
      lines.push(`## ${mod}`, "");
    }
    if (c.file !== file) {
      file = c.file;
      lines.push(`**${file}**`, "", `| Setting | Default | Now |${withNotes ? " Why |" : ""}`, `| --- | --- | --- |${withNotes ? " --- |" : ""}`);
    }
    lines.push(`| \`${cell(c.key)}\` | ${cell(c.defaultValue)} | ${cell(c.value)} |${withNotes ? ` ${cell((c.notes ?? []).join(" / "))} |` : ""}`);
    // blank line after the last row of a file
    const next = changes[changes.indexOf(c) + 1];
    if (!next || next.modName !== c.modName || next.file !== c.file) lines.push("");
  }
  return lines.join("\n");
}

/** Make every change in the list a recommendation (so the whole team's instance gets suggested the same values). */
export function changesToRecommendations(changes: PackChange[], existing: RecommendationMap = {}): RecommendationMap {
  let map = existing;
  const byMod = new Map<string, Recommendation[]>();
  for (const c of changes) byMod.set(c.modId, [...(byMod.get(c.modId) ?? []), { file: c.file, key: c.key, value: c.value }]);
  for (const [modId, items] of byMod) map = upsertRecommendations(map, modId, items);
  return map;
}
