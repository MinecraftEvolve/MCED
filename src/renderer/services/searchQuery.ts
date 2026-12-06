import { ConfigSetting } from "@/types/config.types";
import { sameValue } from "./formats/common";
import { validateSetting } from "./validate";

/**
 * Search operators, combinable with free text: `mod:create file:server type:boolean value:true is:changed is:problem
 * render distance`. Quote values with spaces: `mod:"better foliage"`.
 */
export interface ParsedQuery {
  text: string;
  mod?: string;
  file?: string;
  type?: string;
  value?: string;
  changed?: boolean;
  problem?: boolean;
}

const OPERATOR = /\b(mod|file|type|value|is):("[^"]*"|\S+)/gi;

export function parseQuery(query: string): ParsedQuery {
  const out: ParsedQuery = { text: "" };
  out.text = query
    .replace(OPERATOR, (_m, name: string, raw: string) => {
      const v = raw.replace(/^"|"$/g, "").toLowerCase();
      switch (name.toLowerCase()) {
        case "mod": out.mod = v; break;
        case "file": out.file = v; break;
        case "type": out.type = v; break;
        case "value": out.value = v; break;
        case "is":
          if (v === "changed" || v === "modified") out.changed = true;
          else if (v === "problem" || v === "invalid") out.problem = true;
          break;
      }
      return " ";
    })
    .replace(/\s+/g, " ")
    .trim();
  return out;
}

export const hasOperators = (q: ParsedQuery): boolean =>
  q.mod !== undefined || q.file !== undefined || q.type !== undefined || q.value !== undefined || !!q.changed || !!q.problem;

export interface Searchable {
  modId: string;
  modName: string;
  configFile: string;
  setting: ConfigSetting;
}

const valueText = (s: ConfigSetting) => (typeof s.value === "object" ? JSON.stringify(s.value) : String(s.value)).toLowerCase();

/** Does an indexed setting satisfy every operator and every free-text word? */
export function matchesParsed(item: Searchable, q: ParsedQuery): boolean {
  const s = item.setting;
  if (q.mod !== undefined && !(item.modName.toLowerCase().includes(q.mod) || item.modId.toLowerCase().includes(q.mod))) return false;
  if (q.file !== undefined && !item.configFile.toLowerCase().includes(q.file)) return false;
  if (q.type !== undefined && s.type !== q.type) return false;
  if (q.value !== undefined && !valueText(s).includes(q.value)) return false;
  if (q.changed && !(s.defaultValue !== undefined && !sameValue(s.value, s.defaultValue))) return false;
  if (q.problem && validateSetting(s).length === 0) return false;
  if (q.text) {
    const hay = [s.key, s.label, s.description, s.comment, s.section, valueText(s)].filter(Boolean).join("\n").toLowerCase();
    const flat = hay.replace(/[_\-.]/g, " ");
    return q.text.toLowerCase().split(" ").every((w) => hay.includes(w) || flat.includes(w));
  }
  return true;
}
