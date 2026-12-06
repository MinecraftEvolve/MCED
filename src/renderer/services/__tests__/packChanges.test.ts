import { describe, expect, it } from "vitest";
import { changesMarkdown, changesToRecommendations, collectChanges } from "../packChanges";
import { ConfigFile } from "@/types/config.types";

const file = (name: string, rows: [string, unknown, unknown][]): ConfigFile =>
  ({ name, path: name, filename: name, format: "toml", content: "", settings: rows.map(([key, value, defaultValue]) => ({ key, value, defaultValue, type: "string" })) }) as ConfigFile;

const mods = [
  { modId: "b", name: "Beta", configFiles: [file("b.toml", [["x", 2, 1], ["same", 1, 1], ["noDefault", 1, undefined]])] },
  { modId: "a", name: "Alpha", configFiles: [file("a.toml", [["p|q", "new", "old"]])] },
];

describe("pack changes", () => {
  it("collects only settings that differ from a known default, sorted by mod", () => {
    expect(collectChanges(mods).map((c) => `${c.modName}:${c.key}`)).toEqual(["Alpha:p|q", "Beta:x"]);
  });
  it("renders Markdown with escaped pipes and a table per file", () => {
    const md = changesMarkdown(collectChanges(mods));
    expect(md).toContain("## Alpha");
    expect(md).toContain("| `p\\|q` | old | new |");
    expect(md).toContain("| `x` | 1 | 2 |");
    expect(changesMarkdown([])).toContain("Nothing differs");
  });
  it("turns changes into recommendations", () => {
    const map = changesToRecommendations(collectChanges(mods));
    expect(map.b).toEqual([{ file: "b.toml", key: "x", value: 2 }]);
  });

  it("adds a Why column when settings carry your notes", () => {
    const withNote = [{ modId: "a", name: "Alpha", configFiles: [{ ...file("a.toml", [["x", 2, 1]]), settings: [{ key: "x", value: 2, defaultValue: 1, type: "integer", userComments: [{ id: "1", text: "balance | pass", timestamp: "" }] }] } as ConfigFile] }];
    const md = changesMarkdown(collectChanges(withNote));
    expect(md).toContain("| Setting | Default | Now | Why |");
    expect(md).toContain("| `x` | 1 | 2 | balance \\| pass |");
  });

  it("escapes backslashes before pipes so a value cannot break out of its table cell", () => {
    const value = String.raw`C:\x\|y`; // C:\x\|y
    const md = changesMarkdown(collectChanges([{ modId: "a", name: "A", configFiles: [file("a.toml", [["p", value, "d"]])] }]));
    expect(md).toContain("| d | " + String.raw`C:\\x\\\|y` + " |");
  });
});
