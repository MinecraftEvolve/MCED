/**
 * Minimal Java class-file reader that extracts field annotations (ranges / comments / names)
 * used by annotation-based config systems:
 *   Forge 1.12 `@Config.RangeInt/RangeDouble/Comment/Name`, Cloth AutoConfig `@ConfigEntry.BoundedDiscrete`,
 *   MidnightConfig `@Entry(min, max)`, and similar. It is intentionally generic: any field annotation that
 *   carries numeric `min`/`max` elements is a range, and `Comment`/`Tooltip`-style annotations with a
 *   string `value` are descriptions.
 */

export interface FieldAnnotationInfo {
  field: string;
  /** display/config name when overridden by a @Name-like annotation */
  name?: string;
  min?: number;
  max?: number;
  comment?: string;
}

type Val = number | string | Val[] | null;

class Reader {
  p = 0;
  constructor(private b: Buffer) {}
  u1() {
    return this.b[this.p++];
  }
  u2() {
    const v = this.b.readUInt16BE(this.p);
    this.p += 2;
    return v;
  }
  u4() {
    const v = this.b.readUInt32BE(this.p);
    this.p += 4;
    return v;
  }
  skip(n: number) {
    this.p += n;
  }
  slice(n: number) {
    const s = this.b.subarray(this.p, this.p + n);
    this.p += n;
    return s;
  }
}

interface Pool {
  utf8: Map<number, string>;
  num: Map<number, number>;
}

function readPool(r: Reader): Pool {
  const count = r.u2();
  const utf8 = new Map<number, string>();
  const num = new Map<number, number>();
  for (let i = 1; i < count; i++) {
    const tag = r.u1();
    switch (tag) {
      case 1: {
        const len = r.u2();
        utf8.set(i, r.slice(len).toString("utf8"));
        break;
      }
      case 3:
        num.set(i, r.slice(4).readInt32BE(0));
        break;
      case 4:
        num.set(i, r.slice(4).readFloatBE(0));
        break;
      case 5:
        num.set(i, Number(r.slice(8).readBigInt64BE(0)));
        i++;
        break;
      case 6:
        num.set(i, r.slice(8).readDoubleBE(0));
        i++;
        break;
      case 7: case 8: case 16: case 19: case 20:
        r.skip(2);
        break;
      case 9: case 10: case 11: case 12: case 17: case 18:
        r.skip(4);
        break;
      case 15:
        r.skip(3);
        break;
      default:
        throw new Error(`bad constant tag ${tag}`);
    }
  }
  return { utf8, num };
}

function readElement(r: Reader, pool: Pool): Val {
  const tag = String.fromCharCode(r.u1());
  switch (tag) {
    case "B": case "C": case "I": case "S": case "Z": case "D": case "F": case "J":
      return pool.num.get(r.u2()) ?? null;
    case "s":
      return pool.utf8.get(r.u2()) ?? null;
    case "e":
      r.skip(2);
      return pool.utf8.get(r.u2()) ?? null; // enum constant name
    case "c":
      r.skip(2);
      return null;
    case "@":
      readAnnotation(r, pool);
      return null;
    case "[": {
      const n = r.u2();
      const out: Val[] = [];
      for (let i = 0; i < n; i++) out.push(readElement(r, pool));
      return out;
    }
    default:
      throw new Error(`bad element tag ${tag}`);
  }
}

function readAnnotation(r: Reader, pool: Pool): { type: string; values: Record<string, Val> } {
  const type = pool.utf8.get(r.u2()) ?? "";
  const n = r.u2();
  const values: Record<string, Val> = {};
  for (let i = 0; i < n; i++) {
    const name = pool.utf8.get(r.u2()) ?? "";
    values[name] = readElement(r, pool);
  }
  return { type, values };
}

const simpleName = (desc: string) => desc.replace(/^L|;$/g, "").split(/[/$]/).pop() ?? "";
const isFinite_ = (v: Val): v is number => typeof v === "number" && Number.isFinite(v) && Math.abs(v) < 1e15;

export function parseClassAnnotations(buf: Buffer): FieldAnnotationInfo[] {
  const out: FieldAnnotationInfo[] = [];
  try {
    const r = new Reader(buf);
    if (r.u4() !== 0xcafebabe) return out;
    r.skip(4);
    const pool = readPool(r);
    r.skip(6); // access, this, super
    r.skip(r.u2() * 2); // interfaces
    const fieldCount = r.u2();
    for (let f = 0; f < fieldCount; f++) {
      r.skip(2);
      const field = pool.utf8.get(r.u2()) ?? "";
      r.skip(2);
      const attrs = r.u2();
      const info: FieldAnnotationInfo = { field };
      for (let a = 0; a < attrs; a++) {
        const attrName = pool.utf8.get(r.u2()) ?? "";
        const len = r.u4();
        const end = r.p + len;
        if (attrName === "RuntimeVisibleAnnotations") {
          const n = r.u2();
          for (let i = 0; i < n; i++) {
            const ann = readAnnotation(r, pool);
            const sn = simpleName(ann.type);
            const { min, max, value } = ann.values;
            if (isFinite_(min as Val) || isFinite_(max as Val)) {
              if (isFinite_(min as Val)) info.min = min as number;
              if (isFinite_(max as Val)) info.max = max as number;
            } else if (/^(Comment|Tooltip|Description|Desc)$/i.test(sn)) {
              const text = Array.isArray(value) ? value.filter((x) => typeof x === "string").join(" ") : value;
              if (typeof text === "string" && text.trim()) info.comment = text.trim();
            } else if (/^(Name|SerializedName|ConfigName)$/i.test(sn) && typeof value === "string") {
              info.name = value;
            }
          }
        }
        r.p = end;
      }
      if (info.min !== undefined || info.max !== undefined || info.comment || info.name) out.push(info);
    }
  } catch {
    /* malformed or unsupported class file: report whatever we got */
  }
  return out;
}
