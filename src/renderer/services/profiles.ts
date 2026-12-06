/** Named config profiles ("low-end", "server", ...): saved config patches in `<instance>/.mced/profiles/`. */
export const profilesDir = (instancePath: string) => `${instancePath.replace(/[\\/]+$/, "")}/.mced/profiles`;

const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i; // Windows device names are invalid even with an extension

/** File-system safe, human-readable name; empty if nothing usable is left (or it would be a reserved device name). */
export function sanitizeProfileName(name: string): string {
  const clean = name
    .trim()
    .replace(/[\\/:*?"<>|]/g, "")
    .split("")
    .filter((c) => c.charCodeAt(0) >= 32)
    .join("")
    .replace(/\s+/g, " ")
    .replace(/^\.+/, "")
    .slice(0, 60)
    .replace(/[. ]+$/, "") // Windows drops trailing dots and spaces
    .trim();
  return RESERVED.test(clean) ? "" : clean;
}

export const profilePath = (instancePath: string, name: string) => `${profilesDir(instancePath)}/${sanitizeProfileName(name)}.json`;

/** Profile names from a directory listing. */
export const profileNames = (entries: string[]): string[] =>
  entries
    .filter((e) => e.toLowerCase().endsWith(".json"))
    .map((e) => e.slice(0, -5))
    .sort((a, b) => a.localeCompare(b));
