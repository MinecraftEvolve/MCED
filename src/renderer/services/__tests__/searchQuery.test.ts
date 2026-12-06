import { describe, expect, it } from "vitest";
import { hasOperators, matchesParsed, parseQuery } from "../searchQuery";

const item = (over: object = {}) => ({
  modId: "create",
  modName: "Create",
  configFile: "create-server.toml",
  setting: { key: "maxStackSize", type: "integer", value: 64, defaultValue: 16, range: [1, 32] },
  ...over,
}) as never;

describe("search operators", () => {
  it("parses operators, quoted values and leftover text", () => {
    expect(parseQuery('mod:"better foliage" type:boolean is:changed render distance')).toEqual({
      text: "render distance",
      mod: "better foliage",
      type: "boolean",
      changed: true,
    });
    expect(hasOperators(parseQuery("render distance"))).toBe(false);
    expect(hasOperators(parseQuery("file:server"))).toBe(true);
  });
  it("combines operators with free text", () => {
    expect(matchesParsed(item(), parseQuery("mod:create file:server stack"))).toBe(true);
    expect(matchesParsed(item(), parseQuery("mod:sodium"))).toBe(false);
    expect(matchesParsed(item(), parseQuery("type:integer value:64 is:changed"))).toBe(true);
    expect(matchesParsed(item(), parseQuery("is:problem"))).toBe(true); // 64 is above the 1~32 range
    expect(matchesParsed(item(), parseQuery("is:problem stack nonexistentword"))).toBe(false);
  });
});
