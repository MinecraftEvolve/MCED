/**
 * Setting labels/tooltips recovered from a mod's own language file.
 * Mods ship translations for their config screens (NeoForge `modid.configuration.*`,
 * Cloth AutoConfig `text.autoconfig.modid.option.*`, YACL `modid.config.*` ...) – we reuse them
 * so the editor can show the same names and help texts as the in-game screen.
 */
export interface SettingHint {
  label?: string;
  tooltip?: string;
}
export type HintMap = Record<string, SettingHint>;

export const normalizeKey = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

const TOOLTIP_SUFFIX = /\.(@?tooltip|desc|description|@description)$/i;
const LABEL_SUFFIX = /\.(name|label|title|@name)$/i;
const MARKERS = new Set(["configuration", "config", "configs", "option", "options", "autoconfig", "settings"]);

export function buildHints(modId: string, lang: Record<string, unknown>): HintMap {
  const hints: HintMap = {};
  const id = modId.toLowerCase();
  for (const [rawKey, rawVal] of Object.entries(lang)) {
    if (typeof rawVal !== "string" || !rawVal.trim()) continue;
    const key = rawKey.toLowerCase();
    const segs = key.split(".");
    // must be about this mod and about config
    const hasMod = segs.some((s) => s === id || s.startsWith(id + ":"));
    if (!hasMod || !segs.some((s) => MARKERS.has(s) || s.startsWith("yacl"))) continue;

    let isTooltip = false;
    let path = rawKey;
    if (TOOLTIP_SUFFIX.test(path)) {
      isTooltip = true;
      path = path.replace(TOOLTIP_SUFFIX, "");
    } else if (LABEL_SUFFIX.test(path)) {
      path = path.replace(LABEL_SUFFIX, "");
    }
    const last = path.split(".").pop() ?? "";
    const n = normalizeKey(last);
    // skip structural keys: the mod id itself, the marker words, screen buttons
    if (!n || n === normalizeKey(modId) || MARKERS.has(n) || n === "button" || n === "screen") continue;
    const entry = (hints[n] ??= {});
    if (isTooltip) entry.tooltip ??= clean(rawVal);
    else entry.label ??= clean(rawVal);
  }
  return hints;
}

/** Drop Minecraft formatting codes (§a) and collapse whitespace. */
function clean(v: string): string {
  return v.replace(/§[0-9a-fk-or]/gi, "").replace(/\s+/g, " ").trim();
}

/** Pick the right language file name from a jar listing (prefers en_us). */
export function pickLangEntry(entries: string[], modId: string): string | null {
  const base = `assets/${modId}/lang/`;
  const inLang = entries.filter((e) => e.startsWith(base));
  return (
    inLang.find((e) => e === base + "en_us.json") ??
    inLang.find((e) => e.toLowerCase() === base + "en_us.json") ??
    inLang.find((e) => e.toLowerCase().endsWith("en_us.lang")) ??
    inLang.find((e) => e.endsWith(".json")) ??
    null
  );
}

/** Legacy .lang files are plain key=value lines. */
export function parseLangFile(text: string, entryName: string): Record<string, string> {
  if (entryName.toLowerCase().endsWith(".json")) {
    try {
      return JSON.parse(text.replace(/^\uFEFF/, ""));
    } catch {
      // some mods ship json with comments/trailing commas – fall back to a line scan
      const out: Record<string, string> = {};
      for (const m of text.matchAll(/"([^"\\]+)"\s*:\s*"((?:[^"\\]|\\.)*)"/g)) {
        try {
          out[m[1]] = JSON.parse(`"${m[2]}"`);
        } catch {
          out[m[1]] = m[2];
        }
      }
      return out;
    }
  }
  const out: Record<string, string> = {};
  for (const line of text.split(/\r?\n/)) {
    const m = /^([^#=\s][^=]*)=(.*)$/.exec(line);
    if (m) out[m[1].trim()] = m[2];
  }
  return out;
}
