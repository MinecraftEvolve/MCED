import { describe, expect, it } from "vitest";
import { recommendationsToPatch, removeRecommendation, parseRecommendations, serializeRecommendations, suggestionsFor, upsertRecommendations } from "../recommendations";
import { ConfigFile } from "@/types/config.types";

const cfg = (name: string, settings: Partial<ConfigFile["settings"][number]>[]): ConfigFile =>
  ({
    name,
    path: `/i/config/${name}`,
    filename: name,
    format: "toml",
    content: "",
    settings: settings.map((s) => ({ type: "integer", value: 0, ...s })),
  }) as ConfigFile;

describe("recommendations", () => {
  it("only suggests values that differ and fit the setting type", () => {
    const configs = [cfg("a.toml", [{ key: "threads", value: 1 }, { key: "fog", type: "boolean", value: true }])];
    const out = suggestionsFor(configs, [
      { key: "threads", value: 4, reason: "more chunk threads" },
      { key: "fog", value: true }, // already set
      { key: "fog", value: "yes" }, // wrong type
      { key: "missing", value: 1 },
    ]);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ key: "threads", current: 1, value: 4, reason: "more chunk threads" });
  });

  it("matches the file by name or basename when given", () => {
    const configs = [cfg("sub/a.toml", [{ key: "x", value: 1 }]), cfg("b.toml", [{ key: "x", value: 1 }])];
    expect(suggestionsFor(configs, [{ file: "a.toml", key: "x", value: 2 }]).map((s) => s.configName)).toEqual(["sub/a.toml"]);
  });

  it("round-trips through a stable file and upserts by file + key", () => {
    let map = upsertRecommendations({}, "m", [{ key: "b", value: 1 }, { key: "a", value: 2 }]);
    map = upsertRecommendations(map, "m", [{ key: "b", value: 9 }]);
    const text = serializeRecommendations(map);
    const back = parseRecommendations(text);
    expect(back.m.map((r) => [r.key, r.value])).toEqual([["a", 2], ["b", 9]]);
    expect(serializeRecommendations(back)).toBe(text);
  });

  it("rejects files that are not recommendations and skips malformed entries", () => {
    expect(() => parseRecommendations("{}")).toThrow();
    expect(parseRecommendations('{"mods":{"m":[{"key":"a","value":1},{"nokey":1},"x"]}}').m).toHaveLength(1);
  });

  it("removes a recommendation and drops empty mods", () => {
    let map = upsertRecommendations({}, "m", [{ file: "a.toml", key: "x", value: 1 }, { key: "y", value: 2 }]);
    map = removeRecommendation(map, "m", "a.toml", "x");
    expect(map.m.map((r) => r.key)).toEqual(["y"]);
    expect(removeRecommendation(map, "m", undefined, "y")).toEqual({});
  });

  it("expands file-less recommendations into a patch for the files that have the key", () => {
    const mods = [{ modId: "m", configFiles: [cfg("a.toml", [{ key: "x" }]), cfg("b.toml", [{ key: "y" }])] }];
    const patch = recommendationsToPatch({ m: [{ key: "x", value: 5 }, { file: "b.toml", key: "y", value: 6 }], gone: [{ key: "q", value: 1 }] }, mods);
    expect(patch.mods).toEqual({ m: { "a.toml": { x: 5 }, "b.toml": { y: 6 } } });
  });
});
