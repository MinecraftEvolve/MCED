import { describe, it, expect } from "vitest";
import { parseCfg, setCfgValue } from "../cfg";
import { parseProperties, setPropertiesValue } from "../properties";

const CFG = `# Configuration file

general {
    # Enable it [default: true]
    B:enabled=true
    # Range [range: 1 ~ 10, default: 5]
    I:count=5
    D:ratio=0.5
    S:name=hello world
    # Valid values: FAST, SLOW
    S:mode=FAST
    # list of blocks
    S:blocked <
        minecraft:dirt
        minecraft:stone
     >

    nested {
        I:count=7
    }
}

"quoted section" {
    I:x=3
}
`;

describe("cfg", () => {
  const s = Object.fromEntries(parseCfg(CFG).map((x) => [x.key, x]));
  it("tracks sections (lowercase, nested, quoted) so equal key names don't collide", () => {
    expect(Object.keys(s)).toEqual(["general.enabled", "general.count", "general.ratio", "general.name", "general.mode", "general.blocked", "general.nested.count", "quoted section.x"]);
    expect(s["general.nested.count"].value).toBe(7);
  });
  it("types, ranges, enums and lists", () => {
    expect(s["general.count"]).toMatchObject({ value: 5, type: "range", min: 1, max: 10 });
    expect(s["general.ratio"].type).toBe("float");
    expect(s["general.enabled"].type).toBe("boolean");
    expect(s["general.name"].value).toBe("hello world");
    expect(s["general.mode"]).toMatchObject({ type: "enum", options: ["FAST", "SLOW"] });
    expect(s["general.blocked"]).toMatchObject({ type: "array", value: ["minecraft:dirt", "minecraft:stone"] });
  });
  it("edits scalars (incl. strings) and lists in place", () => {
    let out = setCfgValue(CFG, "general.enabled", false)!;
    out = setCfgValue(out, "general.name", "yo")!;
    out = setCfgValue(out, "general.nested.count", 9)!;
    out = setCfgValue(out, "general.blocked", ["a:b"])!;
    expect(out).toContain("B:enabled=false");
    expect(out).toContain("S:name=yo");
    expect(out).toContain("    nested {\n        I:count=9");
    expect(out).toContain("I:count=5"); // the other "count" untouched
    expect(out).toMatch(/S:blocked <\n\s+a:b\n\s*>/);
    expect(out).toContain("# Range [range: 1 ~ 10, default: 5]");
    expect(setCfgValue(CFG, "nope", 1)).toBeNull();
  });
});

const PROPS = `# top comment

#Minecraft server properties
gamemode=survival
motd=A Minecraft Server
max-players=20
white-list=false
empty=
colon: 5
multi=line1\\
   line2
unicode=caf\\u00e9
path=C:\\\\games
spaced value
! bang
dup=1
dup=2
`;

describe("properties", () => {
  const s = Object.fromEntries(parseProperties(PROPS).map((x) => [x.key, x]));
  it("parses separators, continuations, escapes, empty values", () => {
    expect(s["gamemode"].value).toBe("survival");
    expect(s["max-players"]).toMatchObject({ value: 20, type: "integer" });
    expect(s["white-list"].value).toBe(false);
    expect(s["empty"].value).toBe("");
    expect(s["colon"].value).toBe(5);
    expect(s["multi"].value).toBe("line1line2");
    expect(s["unicode"].value).toBe("café");
    expect(s["path"].value).toBe("C:\\games");
    expect(s["spaced"].value).toBe("value");
  });
  it("comment blocks are scoped to the following key only", () => {
    expect(s["gamemode"].description).toBe("Minecraft server properties");
    expect(s["motd"].description).toBeUndefined();
  });
  it("keeps duplicate keys addressable", () => {
    expect(s["dup"].value).toBe(1);
    expect(s["dup#2"].value).toBe(2);
  });
  it("edits values preserving everything else", () => {
    let out = setPropertiesValue(PROPS, "motd", "Hi there")!;
    out = setPropertiesValue(out, "max-players", 50)!;
    out = setPropertiesValue(out, "multi", "single")!;
    out = setPropertiesValue(out, "path", "D:\\x")!;
    out = setPropertiesValue(out, "unicode", "naïve")!;
    out = setPropertiesValue(out, "dup#2", 3)!;
    expect(out).toContain("motd=Hi there");
    expect(out).toContain("max-players=50");
    expect(out).toContain("multi=single\nunicode=");
    expect(out).toContain("path=D:\\\\x");
    expect(out).toContain("unicode=na\\u00efve"); // original used \u escapes, so keep that style
    expect(out).toContain("dup=1\ndup=3");
    expect(out).toContain("#Minecraft server properties");
    const re = parseProperties(out);
    expect(re.find((x) => x.key === "multi")!.value).toBe("single");
    expect(re.find((x) => x.key === "path")!.value).toBe("D:\\x");
  });
});
