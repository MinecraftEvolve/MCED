import { describe, it, expect } from "vitest";
import { parseClassAnnotations } from "../classAnnotations";

// Compiled from a small Java class with @RangeInt(min=1,max=64) @Comment({"Stack","size"}) int stackSize;
// @RangeDouble(min=-2.5,max=7.5) @Name("power_level") double powerLevel; and an unannotated field.
const CLASS_B64 = "yv66vgAAAEEANQoAAgADBwAEDAAFAAYBABBqYXZhL2xhbmcvT2JqZWN0AQAGPGluaXQ+AQADKClWCQAIAAkHAAoMAAsADAEADG5ldC90ZXN0L0NmZwEACXN0YWNrU2l6ZQEAAUkJAAgADgwADwAQAQAKcG93ZXJMZXZlbAEAAUQJAAgAEgwAEwAUAQAFcGxhaW4BAAFaAQAZUnVudGltZVZpc2libGVBbm5vdGF0aW9ucwEAF0xuZXQvdGVzdC9DZmckUmFuZ2VJbnQ7AQADbWluAwAAAAEBAANtYXgDAAAAQAEAFkxuZXQvdGVzdC9DZmckQ29tbWVudDsBAAV2YWx1ZQEABVN0YWNrAQAEc2l6ZQEAGkxuZXQvdGVzdC9DZmckUmFuZ2VEb3VibGU7BsAEAAAAAAAABkAeAAAAAAAAAQATTG5ldC90ZXN0L0NmZyROYW1lOwEAC3Bvd2VyX2xldmVsAQAEQ29kZQEAC05lc3RNZW1iZXJzBwApAQARbmV0L3Rlc3QvQ2ZnJE5hbWUHACsBABRuZXQvdGVzdC9DZmckQ29tbWVudAcALQEAGG5ldC90ZXN0L0NmZyRSYW5nZURvdWJsZQcALwEAFW5ldC90ZXN0L0NmZyRSYW5nZUludAEADElubmVyQ2xhc3NlcwEABE5hbWUBAAdDb21tZW50AQALUmFuZ2VEb3VibGUBAAhSYW5nZUludAAhAAgAAgAAAAMAAQALAAwAAQAVAAAAHwACABYAAgAXSQAYABlJABoAGwABABxbAAJzAB1zAB4AAQAPABAAAQAVAAAAGQACAB8AAgAXRAAgABlEACIAJAABABxzACUAAQATABQAAAABAAEABQAGAAEAJgAAACEAAwABAAAAFSq3AAEqEAi1AAcqD7UADSoEtQARsQAAAAAAAgAnAAAACgAEACgAKgAsAC4AMAAAACIABAAoAAgAMSYIACoACAAyJggALAAIADMmCAAuAAgANCYI";

describe("parseClassAnnotations", () => {
  const info = parseClassAnnotations(Buffer.from(CLASS_B64, "base64"));
  it("reads int ranges and comments", () => {
    expect(info.find((f) => f.field === "stackSize")).toEqual({ field: "stackSize", min: 1, max: 64, comment: "Stack size" });
  });
  it("reads double ranges and names", () => {
    expect(info.find((f) => f.field === "powerLevel")).toEqual({ field: "powerLevel", min: -2.5, max: 7.5, name: "power_level" });
  });
  it("ignores unannotated fields and garbage", () => {
    expect(info.find((f) => f.field === "plain")).toBeUndefined();
    expect(parseClassAnnotations(Buffer.from("not a class"))).toEqual([]);
  });
});
