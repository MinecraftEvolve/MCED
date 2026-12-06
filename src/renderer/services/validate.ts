import { ConfigSetting } from "@/types/config.types";

/** Human-readable problems with a setting's current value, based on what we know about its limits. */
export function validateSetting(s: ConfigSetting): string[] {
  const problems: string[] = [];
  const numeric = s.type === "integer" || s.type === "float" || s.type === "number" || s.type === "range";
  if (numeric) {
    const n = typeof s.value === "number" ? s.value : Number(s.value);
    if (s.value === "" || Number.isNaN(n)) {
      problems.push("Not a number");
    } else {
      const min = s.min ?? s.range?.[0];
      const max = s.max ?? s.range?.[1];
      if (min !== undefined && n < min) problems.push(`Below the minimum (${min})`);
      if (max !== undefined && n > max) problems.push(`Above the maximum (${max})`);
      if (s.type === "integer" && !Number.isInteger(n)) problems.push("Must be a whole number");
    }
  }
  const options = s.enumValues ?? s.options ?? s.allowedValues;
  if (s.type === "enum" && options && options.length > 0 && !options.includes(String(s.value))) {
    problems.push(`Not one of: ${options.join(", ")}`);
  }
  return problems;
}
