import { describe, it, expect } from "vitest";
import { scoreMatch, bestOwner } from "../configMatching";

const mods = ["create", "create_enchantment_industry", "sodium", "jei", "ae2", "xaerominimap", "xaeroworldmap", "ftbquests", "betterdeserttemples", "alexsmobs", "mekanism", "mekanismgenerators"];

describe("config -> mod matching", () => {
  const cases: [string, string | null][] = [
    ["create-common.toml", "create"],
    ["create_enchantment_industry-common.toml", "create_enchantment_industry"],
    ["sodium-options.json", "sodium"],
    ["jei/jei-client.ini", "jei"],
    ["ae2/common.json", "ae2"],
    ["alexsmobs.toml", "alexsmobs"],
    ["xaero/minimap/xaerominimap.txt", "xaerominimap"],
    ["xaero/world-map/anything.cfg", "xaeroworldmap"],
    ["betterdeserttemples/forge-1_20/config.toml", "betterdeserttemples"],
    ["mekanism/client.toml", "mekanism"],
    ["mekanism-generators.toml", "mekanismgenerators"],
    ["ftbquests/quests/chapters/a.snbt", "ftbquests"],
    ["random-unrelated.toml", null],
    ["common.toml", null],
  ];
  for (const [file, owner] of cases) {
    it(`${file} -> ${owner}`, () => expect(bestOwner(file, mods)).toBe(owner));
  }
  it("doesn't match tiny ids and ignores case/separators", () => {
    expect(scoreMatch("x.toml", "x")).toBe(0);
    expect(scoreMatch("Create-Common.TOML", "CREATE")).toBeGreaterThan(0);
  });
  it("one mod, no ambiguity with a prefix-sharing id", () => {
    expect(scoreMatch("create_enchantment_industry-common.toml", "create")).toBeLessThan(
      scoreMatch("create_enchantment_industry-common.toml", "create_enchantment_industry")
    );
  });
});
