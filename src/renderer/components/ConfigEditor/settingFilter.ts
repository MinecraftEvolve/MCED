import { ConfigSetting } from "@/types/config.types";
import { sameValue } from "@/services/formats/common";
import { validateSetting } from "@/services/validate";

export type SettingFilter = "all" | "modified" | "unsaved" | "pinned" | "problems";

/** True when the value differs from the setting's known default. */
export function isModified(s: ConfigSetting): boolean {
  return s.defaultValue !== undefined && !sameValue(s.value, s.defaultValue);
}

/** Free-text match over key, label, description and the current value. */
export function matchesQuery(s: ConfigSetting, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const hay = [s.key, s.label, s.description, s.comment, s.section, typeof s.value === "object" ? JSON.stringify(s.value) : String(s.value)]
    .filter(Boolean)
    .join("\n")
    .toLowerCase();
  // every word must appear somewhere ("max stack" finds maxStackSize with a description about stacks)
  const flat = hay.replace(/[_\-.]/g, " ");
  return q.split(/\s+/).every((w) => hay.includes(w) || flat.includes(w));
}

export function filterSettings(
  settings: ConfigSetting[],
  query: string,
  filter: SettingFilter,
  original?: ConfigSetting[],
  pins?: Set<string>
): ConfigSetting[] {
  const orig = new Map((original ?? []).map((o) => [o.key, o.value] as const));
  return settings.filter((s) => {
    if (!matchesQuery(s, query)) return false;
    if (filter === "modified") return isModified(s);
    if (filter === "pinned") return !!pins?.has(s.key);
    if (filter === "problems") return validateSetting(s).length > 0;
    if (filter === "unsaved") return orig.has(s.key) && !sameValue(orig.get(s.key), s.value);
    return true;
  });
}

const show = (v: unknown): string =>
  v !== null && typeof v === "object" ? JSON.stringify(v) : String(v);

/** Markdown summary of what differs from the defaults, handy for modpack changelogs and bug reports. */
export function changesReport(fileName: string, settings: ConfigSetting[], modName?: string): string {
  const changed = settings.filter(isModified);
  const title = `### ${modName ? `${modName} – ` : ""}${fileName}`;
  if (changed.length === 0) return `${title}\n\nNo settings differ from their defaults.\n`;
  const esc = (t: string) => t.replace(/\\/g, "\\\\").replace(/\|/g, "\\|").replace(/\n/g, " ");
  const rows = changed.map(
    (s) => `| \`${esc(s.key)}\` | \`${esc(show(s.defaultValue))}\` | \`${esc(show(s.value))}\` |`
  );
  return `${title}\n\n| Setting | Default | Current |\n| --- | --- | --- |\n${rows.join("\n")}\n`;
}
