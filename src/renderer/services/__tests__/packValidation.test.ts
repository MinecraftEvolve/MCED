import { describe, expect, it } from "vitest";
import { scanPack } from "../packValidation";
import { suggestFix } from "../validate";
import { ConfigFile } from "@/types/config.types";

const cfg = (name: string, settings: object[], extra: Partial<ConfigFile> = {}): ConfigFile =>
  ({ name, path: name, filename: name, format: "toml", content: "x=1", settings, ...extra }) as ConfigFile;

describe("scanPack", () => {
  it("collects out-of-range and invalid values across mods, errors first", () => {
    const issues = scanPack([
      { modId: "b", name: "Beta", configFiles: [cfg("b.toml", [{ key: "n", type: "integer", value: 999, range: [1, 10] }])] },
      { modId: "a", name: "Alpha", configFiles: [cfg("a.toml", [], { rawContent: "k=v" })] },
      { modId: "c", configFiles: [cfg("c.toml", [{ key: "ok", type: "integer", value: 5, range: [1, 10] }])] },
    ]);
    expect(issues.map((i) => [i.modName, i.severity, i.key])).toEqual([
      ["Beta", "error", "n"],
      ["Alpha", "warning", ""],
    ]);
    expect(issues[0].message).toMatch(/maximum/);
  });

  it("does not flag empty files or raw text files", () => {
    expect(
      scanPack([
        { modId: "a", configFiles: [cfg("a.toml", [], { content: "  ", rawContent: "" }), cfg("b.txt", [], { format: "raw" })] },
      ])
    ).toEqual([]);
  });

  it("offers clamping fixes only where one is safe", () => {
    expect(suggestFix({ key: "k", type: "integer", value: 99, range: [1, 10] } as never)).toEqual({ value: 10 });
    expect(suggestFix({ key: "k", type: "float", value: -3, min: 0 } as never)).toEqual({ value: 0 });
    expect(suggestFix({ key: "k", type: "integer", value: 3.6 } as never)).toEqual({ value: 4 });
    expect(suggestFix({ key: "k", type: "integer", value: 5, range: [1, 10] } as never)).toBeUndefined();
    expect(suggestFix({ key: "k", type: "string", value: "x" } as never)).toBeUndefined();
    const issues = scanPack([{ modId: "a", configFiles: [cfg("a.toml", [{ key: "n", type: "integer", value: 99, range: [1, 10] }])] }]);
    expect(issues[0].fix).toEqual({ value: 10 });
  });
});
