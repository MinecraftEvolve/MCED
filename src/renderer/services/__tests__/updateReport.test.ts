import { describe, expect, it } from "vitest";
import { buildPatch } from "../configPatch";
import { buildUpdateReport } from "../updateReport";
import { ConfigFile } from "@/types/config.types";

const file = (settings: [string, unknown, unknown][]): ConfigFile =>
  ({
    name: "m.toml",
    path: "/i/config/m.toml",
    filename: "m.toml",
    format: "toml",
    content: "",
    settings: settings.map(([key, value, defaultValue]) => ({ key, value, defaultValue, type: "integer" })),
  }) as ConfigFile;

const mod = (modId: string, version: string, settings: [string, unknown, unknown][]) => ({
  modId,
  version,
  configFiles: [file(settings)],
});

describe("update report", () => {
  const before = [mod("m", "1.0", [["a", 5, 1], ["b", 2, 2], ["old", 1, 1]]), mod("gone", "1.0", [])];
  const patch = buildPatch(before);

  it("records a baseline in the patch", () => {
    expect(patch.meta?.modVersions).toEqual({ m: "1.0", gone: "1.0" });
    expect(patch.meta?.defaults.m["m.toml"]).toEqual({ a: 1 });
    expect(patch.meta?.keys.m["m.toml"]).toEqual(["a", "b", "old"]);
  });

  it("lists mod, key and default changes after an update, and previews the re-apply", () => {
    const after = [mod("m", "2.0", [["a", 1, 10], ["b", 2, 2], ["fresh", 0, 0]]), mod("added", "3", [])];
    const r = buildUpdateReport(after, patch);
    expect(r.modsUpdated).toEqual([{ modId: "m", from: "1.0", to: "2.0" }]);
    expect(r.modsAdded.map((m) => m.modId)).toEqual(["added"]);
    expect(r.modsRemoved.map((m) => m.modId)).toEqual(["gone"]);
    expect(r.newKeys).toEqual([{ modId: "m", file: "m.toml", key: "fresh" }]);
    expect(r.removedKeys).toEqual([{ modId: "m", file: "m.toml", key: "old" }]);
    expect(r.defaultChanges).toEqual([{ modId: "m", file: "m.toml", key: "a", was: 1, now: 10, yours: 5 }]);
    expect(r.preview.applied).toBe(1); // a: 1 -> 5
  });

  it("still previews old patches that have no baseline", () => {
    const { meta, ...old } = patch;
    void meta;
    const r = buildUpdateReport(before, old as typeof patch);
    expect(r.hasBaseline).toBe(false);
    expect(r.modsAdded).toEqual([]);
    expect(r.preview.unchanged).toBe(1);
  });
});
