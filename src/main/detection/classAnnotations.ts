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
  str: Map<number, number>; // String constant -> utf8 index
  ref: Map<number, number>; // Methodref/InterfaceMethodref -> NameAndType index
  nat: Map<number, number>; // NameAndType -> name utf8 index
}

function readPool(r: Reader): Pool {
  const count = r.u2();
  const utf8 = new Map<number, string>();
  const num = new Map<number, number>();
  const str = new Map<number, number>();
  const ref = new Map<number, number>();
  const nat = new Map<number, number>();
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
      case 8:
        str.set(i, r.u2());
        break;
      case 7: case 16: case 19: case 20:
        r.skip(2);
        break;
      case 10: case 11:
        r.skip(2);
        ref.set(i, r.u2());
        break;
      case 12:
        nat.set(i, r.u2());
        r.skip(2);
        break;
      case 9: case 17: case 18:
        r.skip(4);
        break;
      case 15:
        r.skip(3);
        break;
      default:
        throw new Error(`bad constant tag ${tag}`);
    }
  }
  return { utf8, num, str, ref, nat };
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
    const methodCount = r.u2();
    for (let m = 0; m < methodCount; m++) {
      r.skip(6);
      const attrs = r.u2();
      for (let a = 0; a < attrs; a++) {
        const attrName = pool.utf8.get(r.u2()) ?? "";
        const len = r.u4();
        const end = r.p + len;
        if (attrName === "Code") {
          r.skip(4);
          const codeLen = r.u4();
          out.push(...scanBuilderCalls(r.slice(codeLen), pool));
        }
        r.p = end;
      }
    }
  } catch {
    /* malformed or unsupported class file: report whatever we got */
  }
  return out;
}


// ---- builder-call scanning (Forge/NeoForge ModConfigSpec `defineInRange`) ---------------------

/** Byte length of each fixed-size opcode; 0 = variable (switches, wide). */
function opLength(op: number): number {
  if (op <= 0x0f) return 1;
  if (op === 0x10 || op === 0x12) return 2;
  if (op === 0x11 || op === 0x13 || op === 0x14) return 3;
  if (op >= 0x15 && op <= 0x19) return 2;
  if (op <= 0x35) return 1;
  if (op >= 0x36 && op <= 0x3a) return 2;
  if (op <= 0x83) return 1;
  if (op === 0x84) return 3;
  if (op <= 0x98) return 1;
  if (op <= 0xa8) return 3;
  if (op === 0xa9) return 2;
  if (op === 0xaa || op === 0xab || op === 0xc4) return 0;
  if (op <= 0xb1) return 1;
  if (op <= 0xb8) return 3;
  if (op === 0xb9 || op === 0xba) return 5;
  if (op === 0xbb) return 3;
  if (op === 0xbc) return 2;
  if (op === 0xbd) return 3;
  if (op === 0xbe || op === 0xbf) return 1;
  if (op === 0xc0 || op === 0xc1) return 3;
  if (op === 0xc2 || op === 0xc3) return 1;
  if (op === 0xc5) return 4;
  if (op === 0xc6 || op === 0xc7) return 3;
  if (op === 0xc8 || op === 0xc9) return 5;
  return 1;
}

/**
 * Walks a method's bytecode keeping the run of constants pushed right before each call, so
 * `builder.comment("x").defineInRange("size", 8, 1, 64)` yields {field:"size", min:1, max:64, comment:"x"}.
 */
function scanBuilderCalls(code: Buffer, pool: Pool): FieldAnnotationInfo[] {
  const out: FieldAnnotationInfo[] = [];
  let run: (number | string)[] = [];
  let comment: string | undefined;
  // Cloth Config style: `startIntField(Text.translatable("opt.key"), v).setMin(1).setMax(64)`
  let lastKey: string | undefined;
  const chained = new Map<string, FieldAnnotationInfo>();
  let pc = 0;
  const push = (v: number | string | undefined) => {
    if (v === undefined) run = [];
    else run.push(v);
  };
  while (pc < code.length) {
    const op = code[pc];
    let len = opLength(op);
    if (op >= 0x02 && op <= 0x08) push(op - 3); // iconst_m1..5
    else if (op === 0x09 || op === 0x0a) push(op - 0x09); // lconst
    else if (op >= 0x0b && op <= 0x0d) push(op - 0x0b); // fconst
    else if (op === 0x0e || op === 0x0f) push(op - 0x0e); // dconst
    else if (op === 0x10) push(code.readInt8(pc + 1));
    else if (op === 0x11) push(code.readInt16BE(pc + 1));
    else if (op === 0x12 || op === 0x13 || op === 0x14) {
      const idx = op === 0x12 ? code[pc + 1] : code.readUInt16BE(pc + 1);
      const sIdx = pool.str.get(idx);
      const v = sIdx !== undefined ? pool.utf8.get(sIdx) : pool.num.get(idx);
      if (typeof v === "string" && /^[\w-]+(\.[\w-]+){2,}$/.test(v)) lastKey = v; // looks like a translation key
      push(v);
    } else if (op === 0xb6 || op === 0xb7 || op === 0xb9) {
      const nat = pool.ref.get(code.readUInt16BE(pc + 1));
      const name = nat !== undefined ? pool.utf8.get(pool.nat.get(nat) ?? -1) : undefined;
      if (name === "comment" && typeof run[run.length - 1] === "string") {
        comment = run[run.length - 1] as string;
      } else if (name === "defineInRange" || name === "defineInRangeNumber") {
        const nums = run.slice(-3);
        const path = run[run.length - 4];
        if (nums.length === 3 && nums.every((n) => typeof n === "number") && typeof path === "string") {
          const [, min, max] = nums as number[];
          out.push({ field: path.split(".").pop() ?? path, min, max, comment });
        }
        comment = undefined;
      } else if (name === "define" || name?.startsWith("define")) {
        comment = undefined;
      } else if (name && lastKey && /^(setMin|setMax|range)$/.test(name)) {
        const nums = run.filter((n): n is number => typeof n === "number");
        const field = lastKey.split(".").pop() as string;
        const e = chained.get(field) ?? { field };
        if (name === "setMin" && nums.length >= 1) e.min = nums[nums.length - 1];
        else if (name === "setMax" && nums.length >= 1) e.max = nums[nums.length - 1];
        else if (name === "range" && nums.length >= 2) {
          e.min = nums[nums.length - 2];
          e.max = nums[nums.length - 1];
        }
        chained.set(field, e);
      }
      run = [];
    } else {
      run = [];
    }
    if (len === 0) {
      if (op === 0xc4) len = code[pc + 1] === 0x84 ? 6 : 4;
      else {
        const base = (pc + 4) & ~3; // 4-byte aligned operands
        if (op === 0xaa) {
          const lo = code.readInt32BE(base + 4);
          const hi = code.readInt32BE(base + 8);
          len = base + 12 + (hi - lo + 1) * 4 - pc;
        } else {
          const n = code.readInt32BE(base + 4);
          len = base + 8 + n * 8 - pc;
        }
      }
    }
    pc += len;
  }
  out.push(...[...chained.values()].filter((e) => e.min !== undefined || e.max !== undefined));
  return out;
}
