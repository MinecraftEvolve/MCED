import { describe, expect, it } from "vitest";
import { profileNames, profilePath, sanitizeProfileName } from "../profiles";

describe("profiles", () => {
  it("makes names safe for the file system", () => {
    expect(sanitizeProfileName('  Low/End: "pack"?  ')).toBe("LowEnd pack");
    expect(sanitizeProfileName("../../etc")).toBe("etc");
    expect(sanitizeProfileName("...")).toBe("");
    expect(sanitizeProfileName("CON")).toBe("");
    expect(sanitizeProfileName("com1")).toBe("");
    expect(sanitizeProfileName("console")).toBe("console");
    expect(sanitizeProfileName("name. ")).toBe("name");
    expect(sanitizeProfileName("a".repeat(100))).toHaveLength(60);
  });
  it("builds paths inside .mced/profiles and lists names", () => {
    expect(profilePath("/p/", "Server")).toBe("/p/.mced/profiles/Server.json");
    expect(profileNames(["b.json", "a.JSON", "notes.txt"])).toEqual(["a", "b"]);
  });
});
