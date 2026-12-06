/**
 * Location-aware editor for TOML values (tables, dotted keys, multi-line arrays/strings).
 * Only `key = value` lines directly under a [table] are editable; arrays-of-tables ([[x]]) and
 * inline-table members are reported as not editable (null) rather than risking corruption.
 */

interface Span {
  start: number;
  end: number;
  kind: "string" | "array" | "inline-table" | "scalar";
}

function parseKeyPath(text: string): { path: string[]; len: number } | null {
  const path: string[] = [];
  let i = 0;
  for (;;) {
    while (text[i] === " " || text[i] === "\t") i++;
    if (text[i] === '"' || text[i] === "'") {
      const q = text[i++];
      let k = "";
      while (i < text.length && text[i] !== q) {
        if (q === '"' && text[i] === "\\") i++;
        k += text[i++] ?? "";
      }
      i++;
      path.push(k);
    } else {
      const m = text.slice(i).match(/^[A-Za-z0-9_-]+/);
      if (!m) return null;
      path.push(m[0]);
      i += m[0].length;
    }
    while (text[i] === " " || text[i] === "\t") i++;
    if (text[i] === ".") {
      i++;
      continue;
    }
    return { path, len: i };
  }
}

/** Find the end offset of a TOML value starting at `i` (may span lines). */
function valueEnd(s: string, i: number): { end: number; kind: Span["kind"] } {
  const c = s[i];
  if (s.startsWith('"""', i) || s.startsWith("'''", i)) {
    const q = s.substr(i, 3);
    let j = i + 3;
    while (j < s.length && !(s.startsWith(q, j) && s[j + 3] !== q[0])) {
      if (q === '"""' && s[j] === "\\") j++;
      j++;
    }
    return { end: Math.min(j + 3, s.length), kind: "string" };
  }
  if (c === '"' || c === "'") {
    let j = i + 1;
    while (j < s.length && s[j] !== c && s[j] !== "\n") {
      if (c === '"' && s[j] === "\\") j++;
      j++;
    }
    return { end: j + 1, kind: "string" };
  }
  if (c === "[" || c === "{") {
    const open = c;
    const close = c === "[" ? "]" : "}";
    let depth = 0;
    let j = i;
    while (j < s.length) {
      const ch = s[j];
      if (ch === '"' || ch === "'") {
        const e = valueEnd(s, j).end;
        j = e;
        continue;
      }
      if (ch === "#") {
        while (j < s.length && s[j] !== "\n") j++;
        continue;
      }
      if (ch === open) depth++;
      else if (ch === close && --depth === 0) return { end: j + 1, kind: c === "[" ? "array" : "inline-table" };
      j++;
    }
    return { end: s.length, kind: c === "[" ? "array" : "inline-table" };
  }
  let j = i;
  while (j < s.length && s[j] !== "\n" && s[j] !== "#") j++;
  while (j > i && /[ \t\r]/.test(s[j - 1])) j--;
  return { end: j, kind: "scalar" };
}

function collect(content: string): Map<string, Span> {
  const out = new Map<string, Span>();
  let table: string[] | null = [];
  let pos = 0;
  while (pos <= content.length) {
    let eol = content.indexOf("\n", pos);
    if (eol < 0) eol = content.length;
    const line = content.slice(pos, eol);
    const t = line.trim();
    if (t && !t.startsWith("#")) {
      if (t.startsWith("[[")) {
        table = null; // array of tables: not addressable
      } else if (t.startsWith("[")) {
        const kp = parseKeyPath(t.slice(1));
        table = kp ? kp.path : null;
      } else if (table !== null) {
        const lead = line.length - line.trimStart().length;
        const kp = parseKeyPath(line.slice(lead));
        if (kp) {
          const rest = line.slice(lead + kp.len);
          const eq = rest.match(/^\s*=\s*/);
          if (eq) {
            const start = pos + lead + kp.len + eq[0].length;
            const { end, kind } = valueEnd(content, start);
            out.set([...table, ...kp.path].join("."), { start, end, kind });
            // multi-line values: continue after the value's last line
            const nl = content.indexOf("\n", end);
            pos = nl < 0 ? content.length + 1 : nl + 1;
            continue;
          }
        }
      }
    }
    pos = eol + 1;
  }
  return out;
}

function serialize(value: unknown, original: string): string | null {
  if (typeof value === "string") return JSON.stringify(value);
  if (typeof value === "boolean") return String(value);
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return null;
    const wasFloat = /^[-+]?\d*\.\d|[eE]/.test(original) && !/^["']/.test(original);
    return wasFloat && Number.isInteger(value) && !/[eE]/.test(original) ? value.toFixed(1) : String(value);
  }
  if (Array.isArray(value)) {
    const items = value.map((v) => serialize(v, ""));
    if (items.some((x) => x === null)) return null;
    return `[${items.join(", ")}]`;
  }
  return null;
}

export function setTomlValue(content: string, key: string, value: unknown): string | null {
  const span = collect(content).get(key);
  if (!span || span.kind === "inline-table") return null;
  const text = serialize(value, content.slice(span.start, span.end));
  if (text === null) return null;
  return content.slice(0, span.start) + text + content.slice(span.end);
}

/** Line index (0-based) of each key, for comment placement. */
export function tomlKeyLines(content: string): Map<string, number> {
  const out = new Map<string, number>();
  try {
    for (const [path, span] of collect(content)) {
      out.set(path, content.slice(0, span.start).split("\n").length - 1);
    }
  } catch {
    /* unparsable */
  }
  return out;
}
