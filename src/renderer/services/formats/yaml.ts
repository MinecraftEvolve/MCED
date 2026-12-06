import yaml from "js-yaml";
import { ConfigSetting } from "@/types/config.types";
import { hintsFromComments, makeSetting } from "./common";

/**
 * YAML: values come from js-yaml (so flow lists, block lists, anchors etc. are right), while a
 * line scanner finds where each value lives so edits keep comments and layout intact.
 */

interface Loc {
  path: string;
  line: number;
  valueCol: number; // start column of the value text on `line`
  valueEnd: number; // end column (exclusive) before any trailing comment
  kind: "scalar" | "flow" | "block-seq" | "block-scalar" | "empty";
  seqEnd?: number; // last line index of a block sequence
  seqIndent?: string;
  comments: string[];
}

/** Index where a trailing " # comment" starts (outside quotes), or text.length. */
function commentStart(text: string, from = 0): number {
  let quote: string | null = null;
  for (let i = from; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      if (quote === '"' && c === "\\") i++;
      else if (c === quote) quote = null;
    } else if (c === '"' || c === "'") quote = c;
    else if (c === "#" && (i === 0 || /\s/.test(text[i - 1]))) return i;
  }
  return text.length;
}

function scan(content: string): { locs: Map<string, Loc>; lines: string[] } {
  const lines = content.split(/\r?\n/);
  const locs = new Map<string, Loc>();
  const stack: { indent: number; key: string }[] = [];
  let comments: string[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const t = line.trim();
    if (!t) {
      comments = [];
      continue;
    }
    if (t.startsWith("#")) {
      if (!/^#\s*@MCED:/.test(t)) comments.push(t.slice(1).trim());
      continue;
    }
    if (t === "---" || t === "...") {
      comments = [];
      continue;
    }
    const indent = line.length - line.trimStart().length;
    if (t.startsWith("- ") || t === "-") {
      comments = [];
      continue; // list items are handled with their parent key
    }
    const m = line.match(/^(\s*)("[^"]*"|'[^']*'|[^\s#:][^:#]*?)\s*:(?:\s+|$)/);
    if (!m) {
      comments = [];
      continue;
    }
    while (stack.length && stack[stack.length - 1].indent >= indent) stack.pop();
    const key = m[2].replace(/^["']|["']$/g, "");
    const path = [...stack.map((s) => s.key), key].join(".");
    const valueCol = m[0].length;
    const cs = commentStart(line, valueCol);
    const valueText = line.slice(valueCol, cs).trimEnd();

    if (valueText === "") {
      // nested mapping or block sequence or null
      let j = i + 1;
      while (j < lines.length && (!lines[j].trim() || lines[j].trim().startsWith("#"))) j++;
      const next = lines[j];
      const nextIndent = next ? next.length - next.trimStart().length : -1;
      const isSeq = next && /^\s*-(\s|$)/.test(next) && nextIndent >= indent;
      if (isSeq) {
        let end = j;
        for (let k = j; k < lines.length; k++) {
          const lk = lines[k];
          if (!lk.trim() || lk.trim().startsWith("#")) continue;
          const ind = lk.length - lk.trimStart().length;
          if (ind < nextIndent || (ind === nextIndent && !/^\s*-(\s|$)/.test(lk))) break;
          end = k;
        }
        locs.set(path, { path, line: i, valueCol, valueEnd: valueCol, kind: "block-seq", seqEnd: end, seqIndent: next.slice(0, nextIndent), comments });
      } else if (next && nextIndent > indent) {
        stack.push({ indent, key });
      } else {
        locs.set(path, { path, line: i, valueCol, valueEnd: valueCol, kind: "empty", comments });
      }
    } else if (/^[|>][+-]?\d*$/.test(valueText)) {
      locs.set(path, { path, line: i, valueCol, valueEnd: cs, kind: "block-scalar", comments });
    } else if (valueText.startsWith("[") && valueText.endsWith("]")) {
      locs.set(path, { path, line: i, valueCol, valueEnd: valueCol + valueText.length, kind: "flow", comments });
    } else {
      locs.set(path, { path, line: i, valueCol, valueEnd: valueCol + valueText.length, kind: "scalar", comments });
    }
    comments = [];
  }
  return { locs, lines };
}

function flatten(obj: unknown, prefix: string, out: Map<string, unknown>) {
  if (obj && typeof obj === "object" && !Array.isArray(obj)) {
    for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
      flatten(v, prefix ? `${prefix}.${k}` : String(k), out);
    }
  } else if (prefix) {
    out.set(prefix, obj);
  }
}

export function parseYamlSettings(content: string): ConfigSetting[] {
  let data: unknown;
  try {
    data = yaml.load(content, { schema: yaml.CORE_SCHEMA });
  } catch {
    return [];
  }
  const flat = new Map<string, unknown>();
  flatten(data, "", flat);
  const { locs } = scan(content);
  const settings: ConfigSetting[] = [];
  for (const [key, raw] of flat) {
    const value = raw === null || raw === undefined ? "" : raw instanceof Date ? raw.toISOString() : raw;
    const loc = locs.get(key);
    const hints = hintsFromComments(loc?.comments ?? []);
    const section = key.includes(".") ? key.slice(0, key.lastIndexOf(".")) : "";
    settings.push(makeSetting(key, typeof value === "object" && !Array.isArray(value) ? JSON.stringify(value) : value, hints, section));
  }
  return settings;
}

const PLAIN_SAFE = /^[A-Za-z0-9_][A-Za-z0-9_./\\@+-]*$/;

function serializeScalar(v: unknown, originalText: string): string {
  if (typeof v === "boolean" || typeof v === "number") return String(v);
  const s = String(v ?? "");
  const sq = originalText.startsWith("'");
  const dq = originalText.startsWith('"');
  if (sq && !s.includes("'") && !/[\n\r]/.test(s)) return `'${s}'`;
  if (dq) return JSON.stringify(s);
  const ambiguous = /^(true|false|null|~|yes|no|on|off)$/i.test(s) || /^[-+]?[\d.]+(?:[eE][-+]?\d+)?$/.test(s);
  return s !== "" && PLAIN_SAFE.test(s) && !ambiguous ? s : JSON.stringify(s);
}

export function setYamlValue(content: string, key: string, value: unknown): string | null {
  const { locs, lines } = scan(content);
  const loc = locs.get(key);
  if (!loc) return null;
  const nl = content.includes("\r\n") ? "\r\n" : "\n";
  const line = lines[loc.line];

  if (loc.kind === "block-scalar") return null;
  if (Array.isArray(value)) {
    if (loc.kind === "block-seq") {
      const indent = loc.seqIndent ?? "  ";
      const body = value.map((v) => `${indent}- ${serializeScalar(v, "")}`);
      lines.splice(loc.line + 1, (loc.seqEnd ?? loc.line) - loc.line, ...body);
      return lines.join(nl);
    }
    const flow = `[${value.map((v) => serializeScalar(v, "")).join(", ")}]`;
    lines[loc.line] = line.slice(0, loc.valueCol) + flow + line.slice(loc.valueEnd);
    return lines.join(nl);
  }
  if (loc.kind === "block-seq" || loc.kind === "flow") return null;
  if (value !== null && typeof value === "object") return null;
  const original = line.slice(loc.valueCol, loc.valueEnd);
  const text = serializeScalar(value, original);
  const sep = loc.kind === "empty" && !line.endsWith(" ") ? " " : "";
  lines[loc.line] = line.slice(0, loc.valueCol) + sep + text + line.slice(loc.valueEnd);
  return lines.join(nl);
}

/** Line index (0-based) of each leaf key, for comment placement. */
export function yamlKeyLines(content: string): Map<string, number> {
  const out = new Map<string, number>();
  for (const [path, loc] of scan(content).locs) out.set(path, loc.line);
  return out;
}
