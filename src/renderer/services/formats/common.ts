import { ConfigSetting } from "@/types/config.types";

/** Shared helpers for the per-format parsers/editors. No DOM or Electron dependencies. */

const NUMBER_RE = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?$/;

/** Strict scalar parsing: quoted -> string, true/false -> boolean, numeric -> number, else string. */
export function parseScalar(text: string): string | number | boolean {
  const t = text.trim();
  if (t.length >= 2 && ((t[0] === '"' && t.endsWith('"')) || (t[0] === "'" && t.endsWith("'")))) {
    return t.slice(1, -1);
  }
  if (/^true$/i.test(t)) return true;
  if (/^false$/i.test(t)) return false;
  // Leading zeros ("007", "0123") are identifiers/ids, not numbers.
  if (NUMBER_RE.test(t) && !/^[-+]?0\d/.test(t)) return Number(t);
  return t;
}

export interface Hints {
  description?: string;
  min?: number;
  max?: number;
  options?: string[];
  defaultText?: string;
}

const RANGE_RES = [
  /\[\s*range:\s*(-?[\d.]+)\s*(?:~|-|\.\.|to)\s*(-?[\d.]+)/i, // Forge cfg: [range: 1 ~ 10, default: 5]
  /\brange:\s*(-?[\d.]+)\s*(?:~|\.\.|to)\s*(-?[\d.]+)/i, // "Range: 1 ~ 100"
  /\brange:\s*(-?[\d.]+)\s*-\s*(-?[\d.]+)/i,
  /\bmin(?:imum)?:\s*(-?[\d.]+)[,;\s]+max(?:imum)?:\s*(-?[\d.]+)/i,
];

/** Pull range / allowed values / default out of free-text comment lines. */
export function hintsFromComments(lines: string[]): Hints {
  const text = lines.map((l) => l.trim()).filter(Boolean);
  const joined = text.join("\n");
  const hints: Hints = {};
  if (text.length) hints.description = text.join(" ");

  for (const re of RANGE_RES) {
    const m = joined.match(re);
    if (m) {
      const min = Number(m[1]);
      const max = Number(m[2]);
      if (Number.isFinite(min) && Number.isFinite(max) && min <= max) {
        hints.min = min;
        hints.max = max;
        break;
      }
    }
  }

  const allowed = joined.match(/(?:allowed|valid|possible)\s+values?:\s*\[?([^\n\]]+)\]?/i);
  if (allowed) {
    const opts = allowed[1]
      .split(/\s*[,|]\s*/)
      .map((o) => o.trim().replace(/^["']|["']$/g, ""))
      .filter(Boolean);
    if (opts.length > 1 && !/^(any|anything|all)$/i.test(opts[0])) hints.options = opts;
  }

  const def = joined.match(/\bdefault:\s*([^\],\n]+)/i);
  if (def) hints.defaultText = def[1].trim();
  return hints;
}

export function inferType(value: unknown, hints: Hints = {}): ConfigSetting["type"] {
  if (Array.isArray(value)) return "array";
  if (typeof value === "boolean") return "boolean";
  if (hints.options && hints.options.length > 1) return "enum";
  if (typeof value === "number") {
    if (hints.min !== undefined && hints.max !== undefined) return "range";
    return Number.isInteger(value) ? "integer" : "float";
  }
  if (typeof value === "string" && /^(true|false)$/i.test(value)) return "boolean";
  return "string";
}

export function makeSetting(
  key: string,
  value: unknown,
  hints: Hints = {},
  section?: string,
  forcedType?: ConfigSetting["type"]
): ConfigSetting {
  const s: ConfigSetting = {
    key,
    value: value as ConfigSetting["value"],
    defaultValue: value as ConfigSetting["value"],
    type: forcedType ?? inferType(value, hints),
    description: hints.description,
    section: section || undefined,
  };
  if (hints.min !== undefined) {
    s.min = hints.min;
    s.max = hints.max;
    s.range = [hints.min, hints.max as number];
  }
  if (hints.options) {
    s.options = hints.options;
    s.enumValues = hints.options;
  }
  return s;
}

export function sameValue(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

export interface EditResult {
  /** New text, or null when this setting can't be located / edited safely. */
  content: string | null;
}
