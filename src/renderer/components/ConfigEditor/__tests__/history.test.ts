import { describe, it, expect } from "vitest";
import { EditHistory } from "../history";
import { pendingChanges, dirtyPaths } from "../saveReview";
import { validateSetting } from "@/services/validate";

describe("EditHistory", () => {
  it("undoes and redoes in order and merges rapid edits of one setting", () => {
    const h = new EditHistory();
    h.push({ path: "a", key: "x", before: 1, after: 2, at: 1000 });
    h.push({ path: "a", key: "x", before: 2, after: 3, at: 1100 }); // merged
    h.push({ path: "a", key: "y", before: "a", after: "b", at: 5000 });
    expect(h.undo()).toMatchObject({ key: "y", before: "a" });
    expect(h.undo()).toMatchObject({ key: "x", before: 1, after: 3 });
    expect(h.canUndo).toBe(false);
    expect(h.redo()).toMatchObject({ key: "x", after: 3 });
    h.push({ path: "a", key: "z", before: 0, after: 1, at: 9000 });
    expect(h.canRedo).toBe(false); // new edit drops the redo branch
  });
});

describe("saveReview", () => {
  const cfg = (path: string, value: unknown, notes: any[] = []): any => ({ name: path, path, settings: [{ key: "k", value, userComments: notes }] });
  it("lists changed settings and dirty files", () => {
    const orig = [cfg("a", 1), cfg("b", 1)];
    const cur = [cfg("a", 2), cfg("b", 1, [{ id: "1", text: "n", timestamp: "t" }])];
    expect(pendingChanges(orig, cur)).toEqual([{ file: "a", path: "a", key: "k", before: 1, after: 2 }]);
    expect([...dirtyPaths(orig, cur)].sort()).toEqual(["a", "b"]);
  });
});

describe("validateSetting", () => {
  const s = (o: any) => ({ key: "k", value: 5, type: "integer", ...o });
  it("flags range, integer and enum problems", () => {
    expect(validateSetting(s({ value: 5, range: [1, 4] }) as any)).toEqual(["Above the maximum (4)"]);
    expect(validateSetting(s({ value: 0, min: 1 }) as any)).toEqual(["Below the minimum (1)"]);
    expect(validateSetting(s({ value: 1.5 }) as any)).toEqual(["Must be a whole number"]);
    expect(validateSetting(s({ value: "abc" }) as any)).toEqual(["Not a number"]);
    expect(validateSetting(s({ type: "enum", value: "x", enumValues: ["a", "b"] }) as any)[0]).toMatch(/Not one of/);
    expect(validateSetting(s({ value: 3, range: [1, 4] }) as any)).toEqual([]);
  });
});
