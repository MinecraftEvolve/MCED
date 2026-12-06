/**
 * Location-aware editor for JSON / JSON5 / JSONC. Finds the exact character span of a leaf value
 * (by dotted path) and replaces just that span, so comments, key order, quotes and layout survive.
 * Objects are recursed into (same flattening as the parser); arrays are leaves.
 */

interface Span {
  start: number;
  end: number;
  kind: "string" | "array" | "other";
  indent: string; // indentation of the line the value starts on
}

class Scanner {
  i = 0;
  constructor(private s: string) {}
  ws() {
    for (;;) {
      const c = this.s[this.i];
      if (c === " " || c === "\t" || c === "\n" || c === "\r" || c === "﻿") this.i++;
      else if (c === "/" && this.s[this.i + 1] === "/") {
        while (this.i < this.s.length && this.s[this.i] !== "\n") this.i++;
      } else if (c === "/" && this.s[this.i + 1] === "*") {
        const e = this.s.indexOf("*/", this.i + 2);
        this.i = e < 0 ? this.s.length : e + 2;
      } else return;
    }
  }
  string(): string {
    const q = this.s[this.i++];
    let out = "";
    while (this.i < this.s.length && this.s[this.i] !== q) {
      const c = this.s[this.i++];
      if (c === "\\") {
        const n = this.s[this.i++];
        out += n === "n" ? "\n" : n === "t" ? "\t" : n === "u" ? String.fromCharCode(parseInt(this.s.substr(this.i, 4), 16)) : n;
        if (n === "u") this.i += 4;
      } else out += c;
    }
    this.i++;
    return out;
  }
  ident(): string {
    const st = this.i;
    while (this.i < this.s.length && /[A-Za-z0-9_$.-]/.test(this.s[this.i])) this.i++;
    return this.s.slice(st, this.i);
  }
  /** Skip any value, returning its span. */
  skipValue(): { start: number; end: number; kind: Span["kind"] } {
    this.ws();
    const start = this.i;
    const c = this.s[this.i];
    let kind: Span["kind"] = "other";
    if (c === '"' || c === "'") {
      this.string();
      kind = "string";
    } else if (c === "{" || c === "[") {
      kind = c === "[" ? "array" : "other";
      const close = c === "{" ? "}" : "]";
      this.i++;
      for (;;) {
        this.ws();
        if (this.i >= this.s.length) break;
        if (this.s[this.i] === close) {
          this.i++;
          break;
        }
        if (this.s[this.i] === ",") {
          this.i++;
          continue;
        }
        if (c === "{") {
          this.ws();
          this.s[this.i] === '"' || this.s[this.i] === "'" ? this.string() : this.ident();
          this.ws();
          if (this.s[this.i] === ":") this.i++;
        }
        this.skipValue();
      }
    } else {
      while (this.i < this.s.length && !/[,}\]\s]/.test(this.s[this.i]) && !(this.s[this.i] === "/" && /[/*]/.test(this.s[this.i + 1] ?? ""))) this.i++;
    }
    return { start, end: this.i, kind };
  }
}

function collect(text: string): Map<string, Span> {
  const out = new Map<string, Span>();
  const sc = new Scanner(text);
  const indentAt = (pos: number) => {
    const ls = text.lastIndexOf("\n", pos - 1) + 1;
    return text.slice(ls).match(/^\s*/)?.[0] ?? "";
  };
  const walk = (prefix: string) => {
    sc.ws();
    if (text[sc.i] !== "{") {
      sc.skipValue();
      return;
    }
    sc.i++;
    for (;;) {
      sc.ws();
      if (sc.i >= text.length) return;
      if (text[sc.i] === "}") {
        sc.i++;
        return;
      }
      if (text[sc.i] === ",") {
        sc.i++;
        continue;
      }
      const key = text[sc.i] === '"' || text[sc.i] === "'" ? sc.string() : sc.ident();
      sc.ws();
      if (text[sc.i] === ":") sc.i++;
      sc.ws();
      const path = prefix ? `${prefix}.${key}` : key;
      if (text[sc.i] === "{") {
        walk(path);
      } else {
        const sp = sc.skipValue();
        out.set(path, { ...sp, indent: indentAt(sp.start) });
      }
    }
  };
  walk("");
  return out;
}

function serialize(value: unknown, span: Span, original: string): string | null {
  if (typeof value === "string") return JSON.stringify(value);
  if (typeof value === "boolean" || value === null) return String(value);
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return null;
    const wasFloat = /[.eE]/.test(original) && !/^["']/.test(original);
    return wasFloat && Number.isInteger(value) && !/[eE]/.test(original) ? value.toFixed(1) : String(value);
  }
  if (Array.isArray(value)) {
    const multiline = original.includes("\n");
    if (!multiline) return JSON.stringify(value).replace(/,/g, ", ");
    const inner = span.indent + "  ";
    return "[\n" + value.map((v) => inner + JSON.stringify(v)).join(",\n") + "\n" + span.indent + "]";
  }
  return null;
}

export function setJsonValue(content: string, key: string, value: unknown): string | null {
  let spans: Map<string, Span>;
  try {
    spans = collect(content);
  } catch {
    return null;
  }
  const span = spans.get(key);
  if (!span) return null;
  const text = serialize(value, span, content.slice(span.start, span.end));
  if (text === null) return null;
  return content.slice(0, span.start) + text + content.slice(span.end);
}

/** Line index (0-based) where each leaf setting's value starts, for comment placement. */
export function jsonKeyLines(content: string): Map<string, number> {
  const out = new Map<string, number>();
  try {
    for (const [path, span] of collect(content)) {
      out.set(path, content.slice(0, span.start).split("\n").length - 1);
    }
  } catch {
    /* unparsable: no locations */
  }
  return out;
}
