import { describe, it, expect } from "vitest";
import { parseYamlSettings, setYamlValue } from "../yaml";
import { setJsonValue } from "../json";
import { setTomlValue } from "../toml";

const YAML = `# top comment
enabled: true   # inline
name: "quoted"
limits:
  # max things [range: 1 ~ 10]
  max: 5
  names: [a, b]
  deep:
    x: 'str'
blocks:
  - one
  - two
other: 1
empty:
text: |
  multi
  line
`;

describe("yaml", () => {
  const s = Object.fromEntries(parseYamlSettings(YAML).map((x) => [x.key, x]));
  it("parses nested values, flow and block lists, comments and hints", () => {
    expect(s["enabled"]).toMatchObject({ value: true, type: "boolean", description: "top comment" });
    expect(s["limits.max"]).toMatchObject({ value: 5, type: "range", min: 1, max: 10 });
    expect(s["limits.names"]).toMatchObject({ value: ["a", "b"], type: "array" });
    expect(s["blocks"]).toMatchObject({ value: ["one", "two"], type: "array" });
    expect(s["limits.deep.x"].value).toBe("str");
    expect(s["empty"].value).toBe("");
  });
  it("edits scalars keeping comments and quote style", () => {
    let out = setYamlValue(YAML, "enabled", false)!;
    out = setYamlValue(out, "name", 'new "q"')!;
    out = setYamlValue(out, "limits.max", 9)!;
    out = setYamlValue(out, "limits.deep.x", "it's")!;
    expect(out).toContain("enabled: false   # inline");
    expect(out).toContain('name: "new \\"q\\""');
    expect(out).toContain("  max: 9");
    expect(out).toContain('x: "it\'s"');
    expect(out).toContain("# max things [range: 1 ~ 10]");
    expect(parseYamlSettings(out).find((x) => x.key === "name")!.value).toBe('new "q"');
  });
  it("edits flow and block lists", () => {
    let out = setYamlValue(YAML, "limits.names", ["x", "y z"])!;
    out = setYamlValue(out, "blocks", ["a", "b", "c"])!;
    expect(out).toContain('names: [x, "y z"]');
    expect(out).toContain("blocks:\n  - a\n  - b\n  - c\nother: 1");
    expect(parseYamlSettings(out).find((x) => x.key === "blocks")!.value).toEqual(["a", "b", "c"]);
  });
  it("refuses unsafe edits and quotes ambiguous strings", () => {
    expect(setYamlValue(YAML, "text", "x")).toBeNull();
    expect(setYamlValue(YAML, "missing", 1)).toBeNull();
    const out = setYamlValue(YAML, "other", "true")!;
    expect(out).toContain('other: "true"');
  });
  it("fills an empty value", () => {
    expect(setYamlValue(YAML, "empty", "v")).toContain("empty: v");
  });
});

describe("json editor", () => {
  const J = `{
  // comment
  "a": 1,
  "b": { "c": true, 'd': [1, 2], "e": 1.5 },
  f: "x", /* trailing */
  "g": [
    "p",
    "q"
  ],
}`;
  it("replaces values in place, keeping comments, quotes style of keys and trailing commas", () => {
    let out = setJsonValue(J, "a", 2)!;
    out = setJsonValue(out, "b.c", false)!;
    out = setJsonValue(out, "b.d", [3])!;
    out = setJsonValue(out, "b.e", 2)!;
    out = setJsonValue(out, "f", 'y"z')!;
    out = setJsonValue(out, "g", ["only"])!;
    expect(out).toContain("// comment");
    expect(out).toContain('"a": 2,');
    expect(out).toContain('"c": false');
    expect(out).toContain("'d': [3]");
    expect(out).toContain('"e": 2.0');
    expect(out).toContain('f: "y\\"z", /* trailing */');
    expect(out).toContain('"g": [\n    "only"\n  ],\n}');
  });
  it("returns null for unknown paths", () => {
    expect(setJsonValue(J, "nope", 1)).toBeNull();
    expect(setJsonValue("not json", "a", 1)).toBeNull();
  });
  it("handles plain minified JSON", () => {
    expect(setJsonValue('{"a":{"b":1},"c":"x"}', "a.b", 5)).toBe('{"a":{"b":5},"c":"x"}');
  });
});

describe("toml editor", () => {
  const T = `#General
[general]
  #Enable
  enabled = true # trailing
  count = 10
  ratio = 0.25
  name = "a # not a comment"
  list = ["a", "b"] # list
  multi = [
    "x",
    "y", # y
  ]
  "quoted key" = 1
  nested.key = 5
  inline = { a = 1 }
  text = """
line1
line2"""
  after = 1

[general.sub]
  deep = 3

[[tables]]
name = "one"
`;
  it("edits scalars, strings, floats, arrays (incl. multi-line) and sub-tables", () => {
    let out = setTomlValue(T, "general.enabled", false)!;
    out = setTomlValue(out, "general.count", 20)!;
    out = setTomlValue(out, "general.ratio", 1)!;
    out = setTomlValue(out, "general.name", 'b"c')!;
    out = setTomlValue(out, "general.list", ["z"])!;
    out = setTomlValue(out, "general.multi", ["only", "two"])!;
    out = setTomlValue(out, "general.quoted key", 2)!;
    out = setTomlValue(out, "general.nested.key", 6)!;
    out = setTomlValue(out, "general.sub.deep", 4)!;
    out = setTomlValue(out, "general.after", 9)!;
    expect(out).toContain("enabled = false # trailing");
    expect(out).toContain("count = 20");
    expect(out).toContain("ratio = 1.0");
    expect(out).toContain('name = "b\\"c"');
    expect(out).toContain('list = ["z"] # list');
    expect(out).toContain('multi = ["only", "two"]\n  "quoted key" = 2');
    expect(out).toContain("nested.key = 6");
    expect(out).toContain("deep = 4");
    expect(out).toContain("after = 9");
    expect(out).toContain("#General");
    expect(out).toContain('text = """\nline1\nline2"""'); // untouched multi-line string
  });
  it("won't touch inline tables or arrays of tables", () => {
    expect(setTomlValue(T, "general.inline", 1)).toBeNull();
    expect(setTomlValue(T, "tables.name", "x")).toBeNull();
    expect(setTomlValue(T, "general.nope", 1)).toBeNull();
  });
});

import { readUserComments, writeUserComments } from "../userComments";

describe("user notes in yaml / json5", () => {
  it("round-trips a note above a yaml key without touching the rest", () => {
    const y = "# the size\nserver:\n  size: 5 # inline\n  name: a\n";
    const out = writeUserComments(y, "yaml", "server.size", [{ id: "1", timestamp: "2026-01-01", text: "keep low" }])!;
    expect(out).toBe("# the size\nserver:\n  #@MCED: 2026-01-01 | keep low\n  size: 5 # inline\n  name: a\n");
    expect(readUserComments(out, "yaml").get("server.size")?.[0].text).toBe("keep low");
    // replace, then remove
    const out2 = writeUserComments(out, "yaml", "server.size", [])!;
    expect(out2).toBe(y);
  });
  it("round-trips a note in json5 and keeps comments", () => {
    const j = '{\n  // existing\n  "a": { "b": 1 },\n  "c": 2\n}\n';
    const out = writeUserComments(j, "json5", "c", [{ id: "1", timestamp: "t", text: "hi" }])!;
    expect(out).toContain('  //@MCED: t | hi\n  "c": 2');
    expect(readUserComments(out, "json5").get("c")?.[0].text).toBe("hi");
    expect(writeUserComments(out, "json5", "c", [])).toBe(j);
    expect(writeUserComments(j, "json5", "missing", [])).toBeNull();
  });
});

describe("user notes in toml / cfg / properties", () => {
  const note = [{ id: "1", timestamp: "t", text: "n" }];
  it("toml: respects tables", () => {
    const t = "[a]\nx = 1\n[b]\nx = 2\n";
    const out = writeUserComments(t, "toml", "b.x", note)!;
    expect(out).toBe("[a]\nx = 1\n[b]\n#@MCED: t | n\nx = 2\n");
    expect(readUserComments(out, "toml").get("b.x")?.[0].text).toBe("n");
    expect(readUserComments(out, "toml").has("a.x")).toBe(false);
    expect(writeUserComments(out, "toml", "b.x", [])).toBe(t);
  });
  it("properties", () => {
    const p = "# c\na=1\nb=2\n";
    const out = writeUserComments(p, "properties", "b", note)!;
    expect(out).toBe("# c\na=1\n#@MCED: t | n\nb=2\n");
    expect(readUserComments(out, "properties").get("b")?.[0].text).toBe("n");
  });
  it("cfg keeps indentation inside categories", () => {
    const c = "general {\n    I:size=3\n}\n";
    const keys = Array.from((() => { const m = writeUserComments(c, "cfg", "general.size", note); return m ? [m] : []; })());
    expect(keys[0]).toContain("    #@MCED: t | n\n    I:size=3");
  });
});
