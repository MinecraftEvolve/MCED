import { UserComment } from "@/types/config.types";
import { cfgKeyLines } from "./cfg";
import { jsonKeyLines } from "./json";
import { propertiesKeyLines } from "./properties";
import { tomlKeyLines } from "./toml";
import { yamlKeyLines } from "./yaml";

/**
 * MCED user notes, for every editable format.
 *
 *  - Formats with comments (toml, yaml, cfg, properties, json5/jsonc) keep notes in the file itself as
 *    `#@MCED: <timestamp> | <text>` (or `//@MCED:` for json5) directly above the setting. The marker is
 *    ignored by the game and by our own description parsing.
 *  - Formats without comments (strict .json, .snbt) keep notes in a local sidecar store keyed by file
 *    path, so they never touch the file the game reads.
 */

export type InlineFormat = "toml" | "yaml" | "cfg" | "properties" | "json5";

const PREFIX: Record<InlineFormat, string> = { toml: "#", yaml: "#", cfg: "#", properties: "#", json5: "//" };
const LOCATORS: Record<InlineFormat, (c: string) => Map<string, number>> = {
  toml: tomlKeyLines,
  yaml: yamlKeyLines,
  cfg: cfgKeyLines,
  properties: propertiesKeyLines,
  json5: jsonKeyLines,
};
const marker = (f: InlineFormat) => new RegExp(`^\\s*${PREFIX[f].replace(/\//g, "\\/")}\\s*@MCED:\\s*(.*)$`);

/** True when notes can live inside the file. */
export function supportsInlineNotes(format: string, fileName: string): format is InlineFormat {
  if (format === "json5") return /\.(json5|jsonc)$/i.test(fileName);
  return format === "toml" || format === "yaml" || format === "cfg" || format === "properties";
}

/** Collect the notes sitting above each setting. */
export function readUserComments(content: string, format: InlineFormat): Map<string, UserComment[]> {
  const out = new Map<string, UserComment[]>();
  const lines = content.split("\n");
  const re = marker(format);
  for (const [key, line] of LOCATORS[format](content)) {
    const found: UserComment[] = [];
    for (let i = line - 1; i >= 0; i--) {
      const m = re.exec(lines[i].replace(/\r$/, ""));
      if (!m) break;
      const pipe = m[1].indexOf("|");
      if (pipe < 0) continue;
      const timestamp = m[1].slice(0, pipe).trim();
      found.unshift({ id: `${timestamp}-${i}`, timestamp, text: m[1].slice(pipe + 1).trim() });
    }
    if (found.length) out.set(key, found);
  }
  return out;
}

/** Replace the notes above `key`. Returns null when the key can't be located. */
export function writeUserComments(
  content: string,
  format: InlineFormat,
  key: string,
  comments: UserComment[]
): string | null {
  const line = LOCATORS[format](content).get(key);
  if (line === undefined) return null;
  const eol = content.includes("\r\n") ? "\r\n" : "\n";
  const lines = content.split("\n").map((l) => l.replace(/\r$/, ""));
  const re = marker(format);
  let start = line;
  while (start > 0 && re.test(lines[start - 1])) start--;
  const indent = lines[line].match(/^\s*/)?.[0] ?? "";
  const added = comments.map(
    (c) => `${indent}${PREFIX[format]}@MCED: ${c.timestamp} | ${c.text.replace(/\s*\r?\n\s*/g, " ")}`
  );
  lines.splice(start, line - start, ...added);
  return lines.join(eol);
}

// ---- sidecar store (strict json, snbt) -------------------------------------------------------

const STORE_KEY = "mced:notes:v1";
type Store = Record<string, Record<string, UserComment[]>>;

function load(): Store {
  try {
    return JSON.parse(globalThis.localStorage?.getItem(STORE_KEY) ?? "{}");
  } catch {
    return {};
  }
}

export function readSidecarNotes(filePath: string): Map<string, UserComment[]> {
  return new Map(Object.entries(load()[filePath] ?? {}));
}

export function writeSidecarNotes(filePath: string, notes: Record<string, UserComment[]>): void {
  try {
    const store = load();
    const kept = Object.fromEntries(Object.entries(notes).filter(([, v]) => v.length > 0));
    if (Object.keys(kept).length) store[filePath] = kept;
    else delete store[filePath];
    globalThis.localStorage?.setItem(STORE_KEY, JSON.stringify(store));
  } catch {
    /* storage unavailable: notes are best-effort */
  }
}
