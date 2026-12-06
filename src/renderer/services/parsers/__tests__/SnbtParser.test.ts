import { describe, it, expect } from "vitest";
import { SnbtParser } from "../SnbtParser";

const SAMPLE = `{
	# Enable the feature
	enabled: true
	// Radius in chunks
	radius: 16
	general: {
		ratio: 0.5d
		count: 3b # trailing comment
		name: "hello \\"world\\""
		blocked: [
			"a"
			"b"
		]
		nested: {
			deep: 10L
		}
	}
	after_list: false
}
`;

describe("SnbtParser", () => {
  const p = new SnbtParser();

  it("parses scalars with paths, types and comments", () => {
    const s = p.parse(SAMPLE);
    const by = Object.fromEntries(s.map((x) => [x.key, x]));
    expect(by["enabled"]).toMatchObject({ value: true, type: "boolean", description: "Enable the feature" });
    expect(by["radius"]).toMatchObject({ value: 16, type: "integer", description: "Radius in chunks" });
    expect(by["general.ratio"]).toMatchObject({ value: 0.5, type: "float" });
    expect(by["general.count"]).toMatchObject({ value: 3, type: "integer" });
    expect(by["general.name"].value).toBe('hello "world"');
    expect(by["general.nested.deep"].value).toBe(10);
    expect(by["after_list"].value).toBe(false); // list contents don't confuse the walker
    expect(by["general.blocked"]).toBeUndefined();
  });

  it("writes edits back preserving suffixes, comments and untouched lines", () => {
    const s = p.parse(SAMPLE);
    for (const x of s) {
      if (x.key === "enabled") x.value = false;
      if (x.key === "general.ratio") x.value = 2;
      if (x.key === "general.count") x.value = 7;
      if (x.key === "general.nested.deep") x.value = 99;
      if (x.key === "general.name") x.value = 'a"b';
    }
    const out = p.update(SAMPLE, s);
    expect(out).toContain("enabled: false");
    expect(out).toContain("ratio: 2.0d");
    expect(out).toContain("count: 7b # trailing comment");
    expect(out).toContain("deep: 99L");
    expect(out).toContain('name: "a\\"b"');
    expect(out).toContain('"a"\n\t\t\t"b"');
    expect(out).toContain("# Enable the feature");
    expect(p.parse(out).find((x) => x.key === "general.name")?.value).toBe('a"b');
  });

  it("is a no-op when nothing changed", () => {
    expect(p.update(SAMPLE, p.parse(SAMPLE))).toBe(SAMPLE);
  });

  it("keeps CRLF line endings", () => {
    const crlf = SAMPLE.replace(/\n/g, "\r\n");
    const s = p.parse(crlf);
    s.find((x) => x.key === "radius")!.value = 32;
    const out = p.update(crlf, s);
    expect(out).toContain("radius: 32\r\n");
  });
});
