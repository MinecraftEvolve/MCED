import { ConfigFile, ConfigSetting } from "@/types/config.types";
import { ConfigPatch, PatchResult, applyPatch } from "./configPatch";
import { sameValue } from "./formats/common";

interface ModLike {
  modId: string;
  name?: string;
  version?: string;
  configFiles?: ConfigFile[];
}

export interface UpdateReport {
  /** False for patches made before MCED recorded a baseline: only the re-apply preview is available. */
  hasBaseline: boolean;
  modsAdded: { modId: string; version?: string }[];
  modsRemoved: { modId: string; version?: string }[];
  modsUpdated: { modId: string; from: string; to: string }[];
  /** Settings the new mod versions added to files we had seen before. */
  newKeys: { modId: string; file: string; key: string }[];
  /** Settings that are gone from files that still exist. */
  removedKeys: { modId: string; file: string; key: string }[];
  /** Overrides whose upstream default moved: your value may be intended for the old default. */
  defaultChanges: { modId: string; file: string; key: string; was: unknown; now: unknown; yours: unknown }[];
  /** Dry run of re-applying the patch (nothing written). */
  preview: PatchResult;
}

const norm = (p: string) => p.replace(/\\/g, "/").toLowerCase();

function findFile(mod: ModLike | undefined, name: string): ConfigFile | undefined {
  return (
    mod?.configFiles?.find((c) => norm(c.name) === norm(name)) ??
    mod?.configFiles?.find((c) => norm(c.name).split("/").pop() === norm(name).split("/").pop())
  );
}

/** Compare the instance as it is now against the baseline recorded in a patch. Pure: no I/O. */
export function buildUpdateReport(mods: ModLike[], patch: ConfigPatch): UpdateReport {
  const report: UpdateReport = {
    hasBaseline: !!patch.meta,
    modsAdded: [],
    modsRemoved: [],
    modsUpdated: [],
    newKeys: [],
    removedKeys: [],
    defaultChanges: [],
    preview: applyPatch(mods, patch),
  };
  const meta = patch.meta;
  if (!meta) return report;

  const real = mods.filter((m) => !m.modId.startsWith("__"));
  const now = new Map(real.map((m) => [m.modId, m]));
  for (const m of real) {
    if (!(m.modId in meta.modVersions)) {
      if (Object.keys(meta.modVersions).length) report.modsAdded.push({ modId: m.modId, version: m.version });
    } else if (m.version && meta.modVersions[m.modId] && m.version !== meta.modVersions[m.modId]) {
      report.modsUpdated.push({ modId: m.modId, from: meta.modVersions[m.modId], to: m.version });
    }
  }
  for (const [modId, version] of Object.entries(meta.modVersions)) {
    if (!now.has(modId)) report.modsRemoved.push({ modId, version });
  }

  for (const [modId, files] of Object.entries(meta.keys)) {
    const mod = now.get(modId);
    for (const [file, oldKeys] of Object.entries(files)) {
      const cfg = findFile(mod, file);
      if (!cfg) continue;
      const have = new Set(cfg.settings.map((s) => s.key));
      const had = new Set(oldKeys);
      for (const key of have) if (!had.has(key)) report.newKeys.push({ modId, file, key });
      for (const key of had) if (!have.has(key)) report.removedKeys.push({ modId, file, key });
    }
  }

  for (const [modId, files] of Object.entries(meta.defaults)) {
    const mod = now.get(modId);
    for (const [file, defaults] of Object.entries(files)) {
      const cfg = findFile(mod, file);
      if (!cfg) continue;
      for (const [key, was] of Object.entries(defaults)) {
        const s: ConfigSetting | undefined = cfg.settings.find((x) => x.key === key);
        if (!s || s.defaultValue === undefined || was === undefined) continue;
        if (!sameValue(s.defaultValue, was)) {
          report.defaultChanges.push({
            modId,
            file,
            key,
            was,
            now: s.defaultValue,
            yours: patch.mods[modId]?.[file]?.[key],
          });
        }
      }
    }
  }
  return report;
}
