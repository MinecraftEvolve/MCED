import { describe, it, expect } from "vitest";
import { CONFIG_EXTENSIONS, formatForFile } from "../configFormats";

describe("configFormats", () => {
  it("maps known extensions case-insensitively", () => {
    expect(formatForFile("a.TOML")).toBe("toml");
    expect(formatForFile("a.jsonc")).toBe("json5");
    expect(formatForFile("a.conf")).toBe("raw"); // HOCON is edited as text
    expect(formatForFile("server.ini")).toBe("properties");
  });
  it("returns undefined for unknown files", () => {
    expect(formatForFile("a.exe")).toBeUndefined();
    expect(formatForFile("README")).toBeUndefined();
  });
  it("supports snbt and raw-only formats", () => {
    expect(formatForFile("quests.snbt")).toBe("snbt");
    expect(formatForFile("x.mcmeta")).toBe("raw");
    expect(formatForFile("a.zs")).toBe("raw");
  });
  it("scans .txt by default", () => {
    expect(CONFIG_EXTENSIONS).toContain(".txt");
    expect(CONFIG_EXTENSIONS).toContain(".json5");
  });
});
