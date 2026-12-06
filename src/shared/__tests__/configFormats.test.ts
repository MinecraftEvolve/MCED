import { describe, it, expect } from "vitest";
import { CONFIG_EXTENSIONS, formatForFile } from "../configFormats";

describe("configFormats", () => {
  it("maps known extensions case-insensitively", () => {
    expect(formatForFile("a.TOML")).toBe("toml");
    expect(formatForFile("a.jsonc")).toBe("json5");
    expect(formatForFile("a.conf")).toBe("cfg");
    expect(formatForFile("server.ini")).toBe("properties");
  });
  it("returns undefined for unknown files", () => {
    expect(formatForFile("a.exe")).toBeUndefined();
    expect(formatForFile("README")).toBeUndefined();
  });
  it("does not scan .txt by default", () => {
    expect(CONFIG_EXTENSIONS).not.toContain(".txt");
    expect(CONFIG_EXTENSIONS).toContain(".json5");
  });
});
