import { describe, expect, it } from "vitest";
import { parsePins, serializePins, sharedPinsPath } from "../pins";

describe("shared pins file", () => {
  it("serialises sorted and de-duplicated so it diffs cleanly in git", () => {
    const text = serializePins({ zeta: ["b", "a", "a"], alpha: ["x"], empty: [] });
    expect(JSON.parse(text).pins).toEqual({ alpha: ["x"], zeta: ["a", "b"] });
    expect(Object.keys(JSON.parse(text).pins)).toEqual(["alpha", "zeta"]);
  });
  it("parses what it wrote and ignores junk", () => {
    expect(parsePins(serializePins({ m: ["k"] }))).toEqual({ m: ["k"] });
    expect(parsePins('{"pins":{"m":["k",1],"n":"x"}}')).toEqual({ m: ["k"] });
    expect(parsePins("{}")).toEqual({});
  });
  it("lives in the instance's .mced folder", () => {
    expect(sharedPinsPath("/packs/a/")).toBe("/packs/a/.mced/pins.json");
  });
});
