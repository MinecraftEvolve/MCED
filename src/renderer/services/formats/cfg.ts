import { ConfigSetting } from "@/types/config.types";
import { hintsFromComments, makeSetting, parseScalar } from "./common";

/**
 * Forge / legacy `.cfg` (Configuration) files:
 *
 *   general {
 *       # comment [range: 1 ~ 10, default: 5]
 *       I:count=5
 *       B:enabled=true
 *       S:blocked <
 *           minecraft:dirt
 *           minecraft:stone
 *        >
 *   }
 */

interface Entry {
  key: string; // dotted path incl. sections
  type: string; // B I D F S L (or "" when untyped)
  name: string;
  line: number; // line index of "key=value" / "key <"
  isList: boolean;
  listEnd?: number; // index of the closing ">" line
  valueText: string;
  items: string[];
  comments: string[];
  section: string;
}

const unquote = (s: string) => s.trim().replace(/^"(.*)"$/, "$1");

function scan(content: string): { entries: Entry[]; lines: string[] } {
  const lines = content.split(/\r?\n/);
  const entries: Entry[] = [];
  const sections: string[] = [];
  let comments: string[] = [];

  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].trim();
    if (!t) {
      comments = [];
      continue;
    }
    if (t.startsWith("#")) {
      if (!/^#\s*@MCED:/.test(t)) comments.push(t.slice(1).trim());
      continue;
    }
    let m: RegExpMatchArray | null;
    if ((m = t.match(/^("[^"]*"|[^\s{}=<>#]+)\s*\{$/))) {
      sections.push(unquote(m[1]));
      comments = [];
      continue;
    }
    if (t === "}") {
      sections.pop();
      comments = [];
      continue;
    }
    // list:  S:name <
    if ((m = t.match(/^(?:([A-Za-z]):)?("[^"]*"|[^=<>\s][^=<>]*?)\s*<\s*$/))) {
      const items: string[] = [];
      let j = i + 1;
      while (j < lines.length && lines[j].trim() !== ">") {
        const it = lines[j].trim();
        if (it) items.push(it);
        j++;
      }
      const name = unquote(m[2]);
      entries.push({
        key: [...sections, name].join("."),
        type: (m[1] || "").toUpperCase(),
        name,
        line: i,
        isList: true,
        listEnd: j,
        valueText: "",
        items,
        comments,
        section: sections.join("."),
      });
      comments = [];
      i = j;
      continue;
    }
    // scalar:  I:count=5
    if ((m = t.match(/^(?:([A-Za-z]):)?("[^"]*"|[^=\s][^=]*?)\s*=\s?(.*)$/))) {
      const name = unquote(m[2]);
      entries.push({
        key: [...sections, name].join("."),
        type: (m[1] || "").toUpperCase(),
        name,
        line: i,
        isList: false,
        valueText: m[3].trim(),
        items: [],
        comments,
        section: sections.join("."),
      });
      comments = [];
      continue;
    }
    comments = [];
  }
  return { entries, lines };
}

const NUMERIC = new Set(["I", "D", "F", "L"]);

function entryValue(e: Entry): unknown {
  if (e.isList) return NUMERIC.has(e.type) ? e.items.map((x) => (Number.isNaN(Number(x)) ? x : Number(x))) : e.items;
  switch (e.type) {
    case "B":
      return /^true$/i.test(e.valueText);
    case "I":
    case "L":
    case "D":
    case "F": {
      const n = Number(e.valueText);
      return e.valueText !== "" && Number.isFinite(n) ? n : e.valueText;
    }
    case "S":
      return e.valueText; // strings are stored raw (no quotes) in cfg files
    default:
      return parseScalar(e.valueText);
  }
}

export function parseCfg(content: string): ConfigSetting[] {
  return scan(content).entries.map((e) => {
    const value = entryValue(e);
    const hints = hintsFromComments(e.comments);
    const forced = e.isList ? "array" : e.type === "F" || e.type === "D" ? "float" : e.type === "S" && typeof value === "string" && !hints.options ? "string" : undefined;
    const s = makeSetting(e.key, value, hints, e.section, forced as any);
    // "S:mode=FAST" with allowed values -> enum; plain upper-case strings stay strings (no guessing)
    return s;
  });
}

export function setCfgValue(content: string, key: string, value: unknown): string | null {
  const { entries, lines } = scan(content);
  const e = entries.find((x) => x.key === key);
  if (!e) return null;
  const nl = content.includes("\r\n") ? "\r\n" : "\n";

  if (e.isList) {
    if (!Array.isArray(value)) return null;
    const indent = (lines[e.line + 1] ?? "").match(/^\s*/)?.[0] || "        ";
    const body = value.map((v) => indent + String(v));
    lines.splice(e.line + 1, (e.listEnd ?? e.line + 1) - e.line - 1, ...body);
    return lines.join(nl);
  }
  if (Array.isArray(value) || (typeof value === "object" && value !== null)) return null;

  const original = lines[e.line];
  const eq = original.indexOf("=");
  if (eq < 0) return null;
  const sep = original.slice(eq + 1).startsWith(" ") ? "= " : "=";
  let text: string;
  if (typeof value === "boolean") text = String(value);
  else if (typeof value === "number") text = String(value);
  else text = String(value ?? "");
  lines[e.line] = original.slice(0, eq) + sep + text;
  return lines.join(nl);
}

/** Line index (0-based) of each entry, for comment placement. */
export function cfgKeyLines(content: string): Map<string, number> {
  const out = new Map<string, number>();
  for (const e of scan(content).entries) out.set(e.key, e.line);
  return out;
}
