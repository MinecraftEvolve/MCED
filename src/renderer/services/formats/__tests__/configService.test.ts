import { describe, it, expect } from "vitest";
import { ConfigService } from "../../ConfigService";

const svc: any = new (ConfigService as any)();

async function edit(format: string, content: string, changes: Record<string, unknown>) {
  const settings = await svc.parseSettings(content, format);
  for (const s of settings) if (s.key in changes) s.value = changes[s.key];
  return svc.updateConfigContent({ format, rawContent: content, content, settings }) as Promise<{ content: string; failed: string[] }>;
}

describe("ConfigService save path (diff + in-place edit)", () => {
  it("toml incl. lists", async () => {
    const t = `[general]\n  enabled = true\n  list = ["a", "b"]\n  n = 3 # c\n`;
    const r = await edit("toml", t, { "general.enabled": false, "general.list": ["x"], "general.n": "7" });
    expect(r.content).toBe(`[general]\n  enabled = false\n  list = ["x"]\n  n = 7 # c\n`);
    expect(r.failed).toEqual([]);
  });
  it("cfg strings and sections", async () => {
    const r = await edit("cfg", `general {\n    I:count=5\n    S:name=hi\n}\nother {\n    I:count=1\n}\n`, { "other.count": 2, "general.name": "yo" });
    expect(r.content).toBe(`general {\n    I:count=5\n    S:name=yo\n}\nother {\n    I:count=2\n}\n`);
  });
  it("properties strings", async () => {
    const r = await edit("properties", `a=1\nc=text\n`, { a: 2, c: "new" });
    expect(r.content).toBe(`a=2\nc=new\n`);
  });
  it("yaml (previously saved nothing)", async () => {
    const r = await edit("yaml", `enabled: true\nlimits:\n  max: 5 # cap\n`, { enabled: false, "limits.max": 9 });
    expect(r.content).toBe(`enabled: false\nlimits:\n  max: 9 # cap\n`);
  });
  it("json / json5 (previously saved nothing)", async () => {
    const j = await edit("json", `{\n  "a": 1,\n  "b": { "c": true },\n  "e": "x"\n}`, { a: 2, "b.c": false, e: "y" });
    expect(j.content).toBe(`{\n  "a": 2,\n  "b": { "c": false },\n  "e": "y"\n}`);
    const j5 = await edit("json5", `{\n  // c\n  a: 1,\n  b: {c: true}\n}`, { a: 2, "b.c": false });
    expect(j5.content).toBe(`{\n  // c\n  a: 2,\n  b: {c: false}\n}`);
  });
  it("no changes -> identical content, nothing failed", async () => {
    const t = `{\n  "a": 1\n}`;
    const r = await edit("json", t, {});
    expect(r).toEqual({ content: t, failed: [] });
  });
  it("reports settings it can't write safely", async () => {
    const r = await edit("toml", `[t]\ninline = { a = 1 }\n`, { "t.inline.a": 2 });
    expect(r.failed).toEqual(["t.inline.a"]);
    expect(r.content).toBe(`[t]\ninline = { a = 1 }\n`);
  });
});

describe("applyJarInfo", () => {
  it("fills defaults from a bundled file and ranges from annotations, without overriding file-declared data", async () => {
    const content = "stackSize = 20\nother = 5\n";
    const settings = await svc.parseSettings(content, "toml");
    const cfg: any = { name: "m-common.toml", format: "toml", settings };
    await svc.applyJarInfo([cfg], {
      bundled: [{ relativePath: "m-common.toml", content: "stackSize = 8\nother = 1\n" }],
      fields: { stacksize: { min: 1, max: 64, comment: "How big" } },
      hints: { stacksize: { label: "Max Items per Stack" } },
    });
    const st = cfg.settings.find((s: any) => s.key === "stackSize");
    expect(st).toMatchObject({ defaultValue: 8, range: [1, 64], type: "range", description: "How big", label: "Max Items per Stack" });
    expect(cfg.settings.find((s: any) => s.key === "other").defaultValue).toBe(1);
  });
});
