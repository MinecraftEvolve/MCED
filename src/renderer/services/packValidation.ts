import { ConfigFile } from "@/types/config.types";
import { suggestFix, validateSetting } from "./validate";

interface ModLike {
  modId: string;
  name?: string;
  configFiles?: ConfigFile[];
}

export interface PackIssue {
  modId: string;
  modName: string;
  configName: string;
  /** Empty for whole-file problems. */
  key: string;
  /** Path of the config file, for applying `fix`. */
  path: string;
  message: string;
  /** A safe automatic correction (clamp to range / round), when there is one. */
  fix?: { value: number };
  severity: "error" | "warning";
}

/**
 * Every problem we can find in the loaded configs at once: values outside known ranges / option lists
 * (errors) and structured files from which no settings could be read at all (warnings).
 */
export function scanPack(mods: ModLike[]): PackIssue[] {
  const issues: PackIssue[] = [];
  for (const mod of mods) {
    const modName = mod.name ?? mod.modId;
    for (const cfg of mod.configFiles ?? []) {
      if (cfg.format !== "raw" && cfg.settings.length === 0 && (cfg.rawContent ?? cfg.content ?? "").trim() !== "") {
        issues.push({
          modId: mod.modId,
          modName,
          configName: cfg.name,
          path: cfg.path,
          key: "",
          message: "No settings could be read from this file (it may be empty, nested in an unsupported way or broken)",
          severity: "warning",
        });
      }
      for (const s of cfg.settings) {
        const fix = suggestFix(s);
        for (const message of validateSetting(s)) {
          issues.push({ modId: mod.modId, modName, configName: cfg.name, path: cfg.path, key: s.key, message, fix, severity: "error" });
        }
      }
    }
  }
  return issues.sort(
    (a, b) =>
      (a.severity === b.severity ? 0 : a.severity === "error" ? -1 : 1) ||
      a.modName.localeCompare(b.modName) ||
      a.configName.localeCompare(b.configName) ||
      a.key.localeCompare(b.key)
  );
}
