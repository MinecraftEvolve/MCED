import { describe, it, expect } from "vitest";
import { filterSettings, isModified, matchesQuery } from "../settingFilter";
import type { ConfigSetting } from "@/types/config.types";

const mk = (key: string, value: any, defaultValue: any, extra: Partial<ConfigSetting> = {}): ConfigSetting => ({
  key, value, defaultValue, type: "string", ...extra,
});

describe("settingFilter", () => {
  const list = [
    mk("general.maxStackSize", 32, 64, { description: "How many items per stack" }),
    mk("general.enable_fog", true, true, { label: "Render fog" }),
    mk("client.volume", 0.5, 0.5),
  ];
  it("detects modified settings", () => {
    expect(isModified(list[0])).toBe(true);
    expect(isModified(list[1])).toBe(false);
    expect(isModified(mk("x", 1, undefined))).toBe(false);
  });
  it("matches words across key, label, description and value", () => {
    expect(matchesQuery(list[0], "stack items")).toBe(true);
    expect(matchesQuery(list[1], "render fog")).toBe(true);
    expect(matchesQuery(list[1], "enable fog")).toBe(true); // underscores count as spaces
    expect(matchesQuery(list[2], "0.5")).toBe(true);
    expect(matchesQuery(list[2], "nothing")).toBe(false);
  });
  it("filters by modified and unsaved", () => {
    expect(filterSettings(list, "", "modified").map((s) => s.key)).toEqual(["general.maxStackSize"]);
    const original = [mk("client.volume", 0.8, 0.5), mk("general.enable_fog", true, true)];
    expect(filterSettings(list, "", "unsaved", original).map((s) => s.key)).toEqual(["client.volume"]);
    expect(filterSettings(list, "volume", "all")).toHaveLength(1);
  });
});

import { changesReport } from "../settingFilter";
describe("changesReport", () => {
  it("lists only settings that differ, escaping pipes", () => {
    const md = changesReport("a.toml", [
      mk("size", 32, 64),
      mk("same", 1, 1),
      mk("pattern", "a|b", "c"),
    ], "My Mod");
    expect(md).toContain("### My Mod – a.toml");
    expect(md).toContain("| `size` | `64` | `32` |");
    expect(md).toContain("`a\\|b`");
    expect(md).not.toContain("same");
    expect(changesReport("a.toml", [mk("x", 1, 1)])).toContain("No settings differ");
  });
});
