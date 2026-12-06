import { describe, it, expect } from "vitest";
import { checkSyntax } from "../syntaxCheck";

describe("checkSyntax", () => {
  it("accepts valid content", () => {
    expect(checkSyntax("a.toml", 'a = 1\n[s]\nb = "x"')).toBeNull();
    expect(checkSyntax("a.json", '{"a":1}')).toBeNull();
    expect(checkSyntax("a.yml", "a: 1\nb:\n  - x")).toBeNull();
  });
  it("accepts JSON with comments in .json but not garbage", () => {
    expect(checkSyntax("a.json", '{\n // c\n "a": 1,\n}')).toBeNull();
    expect(checkSyntax("a.json", "{ nope")).toBeTruthy();
  });
  it("reports toml and yaml errors", () => {
    expect(checkSyntax("a.toml", "a = = 1")).toBeTruthy();
    expect(checkSyntax("a.yaml", "a: [1, 2")).toBeTruthy();
  });
  it("does not check unknown or lenient formats", () => {
    expect(checkSyntax("a.cfg", "{{{")).toBeNull();
    expect(checkSyntax("a.zs", "???")).toBeNull();
  });
});

describe("player list files", () => {
  it("validates ops/whitelist/banned shapes", () => {
    expect(checkSyntax("ops.json", '[{"uuid":"a","name":"b","level":4}]')).toBeNull();
    expect(checkSyntax("ops.json", '[{"uuid":"a","name":"b","level":9}]')).toMatch(/level/);
    expect(checkSyntax("whitelist.json", '{"a":1}')).toMatch(/array/);
    expect(checkSyntax("whitelist.json", '[{"name":"x"}]')).toMatch(/uuid/);
    expect(checkSyntax("banned-ips.json", '[{"ip":"1.2.3.4"}]')).toBeNull();
  });
});
