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

// Compiled from a class calling builder.comment("..").defineInRange("name", default, min, max) incl. a switch.
const BUILDER_B64 = "yv66vgAAAEEARwoAAgADBwAEDAAFAAYBABBqYXZhL2xhbmcvT2JqZWN0AQAGPGluaXQ+AQADKClWCAAIAQAHZ2VuZXJhbAoACgALBwAMDAANAA4BABduZXQvc3BlYy9Db21tb25Db25maWckQgEABHB1c2gBAC0oTGphdmEvbGFuZy9TdHJpbmc7KUxuZXQvc3BlYy9Db21tb25Db25maWckQjsIABABABJIb3cgbWFueSBpdGVtcyBmaXQKAAoAEgwAEwAOAQAHY29tbWVudAgAFQEACG1heEl0ZW1zCgAKABcMABgAGQEADWRlZmluZUluUmFuZ2UBABgoTGphdmEvbGFuZy9TdHJpbmc7SUlJKUkIABsBAARmbGFnCgAKAB0MAB4AHwEABmRlZmluZQEAFihMamF2YS9sYW5nL1N0cmluZztaKVoIACEBAAVTcGVlZAgAIwEADHNwZWVkLmZhY3RvcgY/+AAAAAAAAAY/0AAAAAAAAAZA+GoAAAAAAAoACgArDAAYACwBABgoTGphdmEvbGFuZy9TdHJpbmc7REREKUQIAC4BAANiaWcFAAAAAAAAAAUF//////////0FAAAAF0h26AAKAAoANgwAGAA3AQAYKExqYXZhL2xhbmcvU3RyaW5nO0pKSilKCAA5AQABYQgAOwEAAWIIAD0BAAthZnRlclN3aXRjaAcAPwEAFW5ldC9zcGVjL0NvbW1vbkNvbmZpZwEABENvZGUBAAVidWlsZAEAHChMbmV0L3NwZWMvQ29tbW9uQ29uZmlnJEI7KVYBAA1TdGFja01hcFRhYmxlAQALTmVzdE1lbWJlcnMBAAxJbm5lckNsYXNzZXMBAAFCACEAPgACAAAAAAACAAEABQAGAAEAQAAAABEAAQABAAAABSq3AAGxAAAAAAAIAEEAQgABAEAAAACsAAgAAgAAAJEqEge2AAlXKhIPtgAREhQQCAQQQLYAFlcqEhoEtgAcVyoSILYAERIiFAAkFAAmFAAotgAqWCoSLRQALxQAMRQAM7YANVgGPBurAAAAAAAAPQAAAAMAAAABAAAAJAAAAAIAAAAvAAAAZAAAADoqEjgEtgAcV6cAESoSOgO2ABxXpwAGpwADKhI8BQMQCrYAFlexAAAAAQBDAAAACQAE/ABsAQoKAgACAEQAAAAEAAEACgBFAAAACgABAAoAPgBGAAg=";

describe("builder call scanning (ModConfigSpec style)", () => {
  const info = parseClassAnnotations(Buffer.from(BUILDER_B64, "base64"));
  const by = (n: string) => info.find((f) => f.field === n);
  it("reads int ranges with their comment", () => {
    expect(by("maxItems")).toEqual({ field: "maxItems", min: 1, max: 64, comment: "How many items fit" });
  });
  it("reads double and long ranges and uses the last path segment", () => {
    expect(by("factor")).toEqual({ field: "factor", min: 0.25, max: 100000, comment: "Speed" });
    expect(by("big")).toMatchObject({ min: -3, max: 100000000000 });
  });
  it("keeps decoding after a switch and ignores plain define()", () => {
    expect(by("afterSwitch")).toMatchObject({ min: 0, max: 10 });
    expect(by("flag")).toBeUndefined();
  });
});
