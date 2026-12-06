import { describe, it, expect } from "vitest";
import { applyPatch, buildPatch, parsePatch } from "../configPatch";

const cfg = (name: string, settings: any[]): any => ({ name, path: "/c/" + name, settings });
const mods: any[] = [
  {
    modId: "create",
    configFiles: [
      cfg("create-common.toml", [
        { key: "speed", value: 128, defaultValue: 256, type: "integer" },
        { key: "fast", value: true, defaultValue: true, type: "boolean" },
      ]),
    ],
  },
];

describe("config patch", () => {
  it("exports only settings that differ from their defaults", () => {
    const p = buildPatch(mods, new Date("2026-01-01T00:00:00Z"));
    expect(p.mods).toEqual({ create: { "create-common.toml": { speed: 128 } } });
  });
  it("applies to another instance, reporting what could not be applied", () => {
    const target: any[] = [
      { modId: "create", configFiles: [cfg("create-common.toml", [{ key: "speed", value: 256, type: "integer" }, { key: "fast", value: true, type: "boolean" }])] },
    ];
    const patch = {
      format: "mced-config-patch" as const, version: 1 as const, createdAt: "",
      mods: { create: { "create-common.toml": { speed: 64, fast: "yes", gone: 1 } }, sodium: { "x.json": { a: 1 } } },
    };
    const r = applyPatch(target, patch);
    expect(r.changes).toEqual([{ modId: "create", file: "create-common.toml", key: "speed", from: 256, to: 64 }]);
    expect(r.applied).toBe(1);
    expect(r.changed[0].settings.find((s) => s.key === "speed")?.value).toBe(64);
    expect(target[0].configFiles[0].settings[0].value).toBe(256); // originals untouched
    expect(r.skipped.map((s) => s.reason).sort()).toEqual(["expected a boolean", "mod not installed", "setting not found"]);
  });
  it("rejects files that are not patches", () => {
    expect(() => parsePatch('{"a":1}')).toThrow(/not an MCED/);
    expect(parsePatch(JSON.stringify(buildPatch([]))).version).toBe(1);
  });
});
