import { UserComment } from "@/types/config.types";
import { jsonKeyLines } from "./json";
import { yamlKeyLines } from "./yaml";

/**
 * MCED user notes for formats without a TOML-style `#` comment convention.
 * Stored as `#@MCED: <timestamp> | <text>` (yaml) or `//@MCED: ...` (json5/jsonc) on the lines
 * directly above the setting. Strict `.json` has no comments, so notes are not supported there.
 */

type Fmt = "yaml" | "json5";
const prefixFor = (f: Fmt) => (f === "yaml" ? "#" : "//");
const marker = (f: Fmt) => new RegExp(`^\\s*${f === "yaml" ? "#" : "//"}\\s*@MCED:\\s*(.*)$`);
const keyLines = (f: Fmt, content: string) => (f === "yaml" ? yamlKeyLines(content) : jsonKeyLines(content));

export function supportsUserComments(format: string, fileName: string): format is Fmt {
  if (format === "yaml") return true;
  return format === "json5" && /\.(json5|jsonc)$/i.test(fileName);
}

/** Collect the notes sitting above each setting. */
export function readUserComments(content: string, format: Fmt): Map<string, UserComment[]> {
  const out = new Map<string, UserComment[]>();
  const lines = content.split("\n");
  const re = marker(format);
  for (const [key, line] of keyLines(format, content)) {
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
  format: Fmt,
  key: string,
  comments: UserComment[]
): string | null {
  const line = keyLines(format, content).get(key);
  if (line === undefined) return null;
  const eol = content.includes("\r\n") ? "\r\n" : "\n";
  const lines = content.split("\n").map((l) => l.replace(/\r$/, ""));
  const re = marker(format);
  let start = line;
  while (start > 0 && re.test(lines[start - 1])) start--;
  const indent = lines[line].match(/^\s*/)?.[0] ?? "";
  const added = comments.map(
    (c) => `${indent}${prefixFor(format)}@MCED: ${c.timestamp} | ${c.text.replace(/\s*\r?\n\s*/g, " ")}`
  );
  lines.splice(start, line - start, ...added);
  return lines.join(eol);
}
