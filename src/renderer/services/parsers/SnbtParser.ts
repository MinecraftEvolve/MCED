import { ConfigSetting } from "@/types/config.types";

/**
 * Line-based reader/writer for SNBT config files (FTB Quests, FTB Chunks, FTB Essentials, ...).
 *
 *   # comment            // comment
 *   section: {
 *       enabled: true
 *       radius: 16
 *       ratio: 0.5d
 *       name: "hello"
 *   }
 *
 * Scalars (booleans, numbers with type suffix, strings) become editable settings. Lists and
 * single-line compact compounds are intentionally left untouched so they are never corrupted;
 * edit those in the raw editor.
 */

const NUMBER_RE = /^(-?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)([bBsSlLfFdD]?)$/;

interface Line {
  index: number;
  path: string;
  key: string;
  valueText: string; // raw text after "key:" without trailing comment
  valueStart: number; // column where valueText starts in the original line
  comments: string[];
}

function stripComment(text: string): string {
  // Remove a trailing "# ..." or "// ..." that is outside of a string.
  let quote: string | null = null;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      if (c === "\\") i++;
      else if (c === quote) quote = null;
    } else if (c === '"' || c === "'") quote = c;
    else if (c === "#" || (c === "/" && text[i + 1] === "/")) return text.slice(0, i);
  }
  return text;
}

function unquoteKey(k: string): string {
  return k.replace(/^["']|["']$/g, "");
}

/** Walk the file and yield each scalar `key: value` line with its dotted path. */
function walk(content: string): Line[] {
  const out: Line[] = [];
  const stack: string[] = [];
  let listDepth = 0;
  let comments: string[] = [];
  const lines = content.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const t = raw.trim();
    if (!t) {
      comments = [];
      continue;
    }
    if (t.startsWith("#") || t.startsWith("//")) {
      comments.push(t.replace(/^(#|\/\/)\s?/, ""));
      continue;
    }

    const code = stripComment(t).trim();

    if (listDepth > 0) {
      for (const ch of code) {
        if (ch === "[") listDepth++;
        else if (ch === "]") listDepth--;
      }
      comments = [];
      continue;
    }
    if (code === "{") {
      stack.push("");
      continue;
    }
    if (code === "}" || code === "},") {
      stack.pop();
      comments = [];
      continue;
    }

    const m = code.match(/^("[^"]*"|'[^']*'|[A-Za-z0-9_.+-]+)\s*:\s*(.*)$/);
    if (!m) {
      comments = [];
      continue;
    }
    const key = unquoteKey(m[1]);
    const value = m[2].trim();

    if (value === "{") {
      stack.push(key);
      comments = [];
      continue;
    }
    if (value.startsWith("[")) {
      let depth = 0;
      for (const ch of value) {
        if (ch === "[") depth++;
        else if (ch === "]") depth--;
      }
      listDepth = Math.max(depth, 0);
      comments = [];
      continue;
    }
    if (value.startsWith("{") || value === "") {
      comments = [];
      continue; // compact compound: leave for raw editing
    }

    const path = [...stack.filter(Boolean), key].join(".");
    out.push({
      index: i,
      path,
      key,
      valueText: value.replace(/,$/, ""),
      valueStart: raw.indexOf(value, raw.indexOf(":") + 1),
      comments,
    });
    comments = [];
  }
  return out;
}

function toSetting(l: Line): ConfigSetting | null {
  const v = l.valueText;
  const section = l.path.includes(".") ? l.path.slice(0, l.path.lastIndexOf(".")) : "";
  const base = {
    key: l.path,
    section,
    description: l.comments.length ? l.comments.join(" ") : undefined,
    comment: l.comments.length ? l.comments.join("\n") : undefined,
  };
  if (v === "true" || v === "false") {
    const value = v === "true";
    return { ...base, value, defaultValue: value, type: "boolean" };
  }
  const n = v.match(NUMBER_RE);
  if (n) {
    const value = Number(n[1]);
    const isFloat = /[.eE]/.test(n[1]) || /[fFdD]/.test(n[2]);
    return { ...base, value, defaultValue: value, type: isFloat ? "float" : "integer" };
  }
  if (/^"(?:[^"\\]|\\.)*"$/.test(v) || /^'(?:[^'\\]|\\.)*'$/.test(v)) {
    const value = v.slice(1, -1).replace(/\\(["'\\])/g, "$1");
    return { ...base, value, defaultValue: value, type: "string" };
  }
  return null; // unquoted word / unknown: leave to raw editor
}

export class SnbtParser {
  parse(content: string): ConfigSetting[] {
    return walk(content)
      .map(toSetting)
      .filter((s): s is ConfigSetting => s !== null);
  }

  /** Apply edited setting values back onto the original text, preserving everything else. */
  update(content: string, settings: ConfigSetting[]): string {
    const byPath = new Map(settings.map((s) => [s.key, s]));
    const lines = content.split(/(\r?\n)/); // keep original newlines at odd indices
    for (const l of walk(content)) {
      const s = byPath.get(l.path);
      if (!s) continue;
      const next = this.format(s, l.valueText);
      if (next === null || next === l.valueText) continue;
      const li = l.index * 2;
      const original = lines[li];
      const pos = original.indexOf(l.valueText, l.valueStart >= 0 ? l.valueStart : 0);
      if (pos < 0) continue;
      lines[li] = original.slice(0, pos) + next + original.slice(pos + l.valueText.length);
    }
    return lines.join("");
  }

  private format(s: ConfigSetting, oldText: string): string | null {
    const v = s.value;
    if (typeof v === "boolean") return String(v);
    if (typeof v === "number") {
      if (!Number.isFinite(v)) return null;
      const suffix = oldText.match(NUMBER_RE)?.[2] ?? "";
      let text = String(v);
      if (/[fFdD]/.test(suffix) && !/[.eE]/.test(text)) text += ".0";
      return text + suffix;
    }
    if (typeof v === "string") {
      const q = oldText.startsWith("'") ? "'" : '"';
      return q + v.replace(/\\/g, "\\\\").split(q).join("\\" + q) + q;
    }
    return null;
  }
}
