import { ConfigSetting } from "@/types/config.types";
import { hintsFromComments, makeSetting, parseScalar } from "./common";

/**
 * java.util.Properties-compatible reader/editor (server.properties, *.properties, *.ini key=value):
 * comments (# and !), continuation lines, `=` `:` or whitespace separators, \uXXXX escapes.
 * An optional `##[section]` marker (used by a few mods) sets the section.
 */

interface Entry {
  key: string;
  raw: string; // raw (still escaped) value text
  value: string; // unescaped
  start: number; // first line index
  end: number; // last line index (continuations)
  valueCol: number; // column in the first line where value starts
  comments: string[];
  section: string;
  hasUnicodeEscape: boolean;
}

function unescape(s: string): string {
  return s.replace(/\\(u[0-9a-fA-F]{4}|.)/g, (_m, g: string) => {
    if (g[0] === "u" && g.length === 5) return String.fromCharCode(parseInt(g.slice(1), 16));
    switch (g) {
      case "n": return "\n";
      case "t": return "\t";
      case "r": return "\r";
      case "f": return "\f";
      default: return g;
    }
  });
}

function escapeValue(s: string, escapeNonAscii: boolean): string {
  let out = s.replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/\r/g, "\\r").replace(/\t/g, "\\t");
  if (/^\s/.test(out)) out = "\\" + out;
  if (escapeNonAscii) out = out.replace(/[^ -~]/g, (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"));
  return out;
}

/** True when the line ends in an odd number of backslashes (continuation). */
const continues = (line: string) => (line.match(/\\+$/)?.[0].length ?? 0) % 2 === 1;

function scan(content: string): { entries: Entry[]; lines: string[] } {
  const lines = content.split(/\r?\n/);
  const entries: Entry[] = [];
  let comments: string[] = [];
  let section = "";

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const t = line.trimStart();
    if (!t.trim()) {
      comments = [];
      continue;
    }
    if (t.startsWith("##[") && t.trimEnd().endsWith("]")) {
      section = t.trim().slice(3, -1);
      comments = [];
      continue;
    }
    if (t.startsWith("#") || t.startsWith("!")) {
      const c = t.slice(1).trim();
      if (c && !c.startsWith("@MCED:")) comments.push(c);
      continue;
    }
    // [section] headers in .ini-style files
    const sec = t.trim().match(/^\[([^\]]+)\]$/);
    if (sec) {
      section = sec[1];
      comments = [];
      continue;
    }

    const lead = line.length - t.length;
    // key ends at first unescaped '=', ':' or whitespace
    let k = 0;
    while (k < t.length) {
      const c = t[k];
      if (c === "\\") k += 2;
      else if (c === "=" || c === ":" || c === " " || c === "\t") break;
      else k++;
    }
    const key = unescape(t.slice(0, k));
    let v = k;
    while (v < t.length && (t[v] === " " || t[v] === "\t")) v++;
    if (v < t.length && (t[v] === "=" || t[v] === ":")) {
      v++;
      while (v < t.length && (t[v] === " " || t[v] === "\t")) v++;
    }
    let raw = t.slice(v);
    const start = i;
    let end = i;
    while (continues(lines[end]) && end + 1 < lines.length) {
      raw = raw.slice(0, -1) + lines[end + 1].trimStart();
      end++;
    }
    if (end === start && continues(lines[start])) raw = raw.slice(0, -1);
    entries.push({
      key,
      raw,
      value: unescape(raw),
      start,
      end,
      valueCol: lead + v,
      comments,
      section,
      hasUnicodeEscape: /\\u[0-9a-fA-F]{4}/.test(raw),
    });
    comments = [];
    i = end;
  }
  return { entries, lines };
}

export function parseProperties(content: string): ConfigSetting[] {
  const seen = new Map<string, number>();
  return scan(content).entries.map((e) => {
    const hints = hintsFromComments(e.comments);
    // An empty value stays an empty string (it used to become the number 0).
    const value = e.value.trim() === "" ? "" : parseScalar(e.value);
    // Duplicate keys are legal in .properties (last one wins); keep both visible but unique.
    const n = (seen.get(e.key) ?? 0) + 1;
    seen.set(e.key, n);
    return makeSetting(n > 1 ? `${e.key}#${n}` : e.key, value, hints, e.section);
  });
}

export function setPropertiesValue(content: string, key: string, value: unknown): string | null {
  const { entries, lines } = scan(content);
  const m = key.match(/^(.*)#(\d+)$/);
  const nth = m ? Number(m[2]) : 1;
  const bare = m ? m[1] : key;
  const e = entries.filter((x) => x.key === bare)[nth - 1];
  if (!e || Array.isArray(value) || (typeof value === "object" && value !== null)) return null;
  const nl = content.includes("\r\n") ? "\r\n" : "\n";
  const text = escapeValue(String(value ?? ""), e.hasUnicodeEscape);
  const first = lines[e.start];
  lines.splice(e.start, e.end - e.start + 1, first.slice(0, e.valueCol) + text);
  return lines.join(nl);
}

/** Line index (0-based) of each entry, for comment placement. */
export function propertiesKeyLines(content: string): Map<string, number> {
  const out = new Map<string, number>();
  for (const e of scan(content).entries) out.set(e.key, e.start);
  return out;
}
