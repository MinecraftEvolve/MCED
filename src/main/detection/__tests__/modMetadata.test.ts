import { describe, it, expect } from "vitest";
import fs from "fs";
import os from "os";
import path from "path";
import AdmZip from "adm-zip";
import { parseModsToml, parseFabricModJson, parseQuiltModJson, parseMcmodInfo, resolveVersion } from "../modMetadata";
import { JarScanner } from "../../jar-scanner";

describe("parseModsToml", () => {
  it("parses a normal mods.toml and skips system entries", () => {
    const t = `modLoader="javafml"\nlicense="MIT"\n[[mods]]\nmodId="forge"\n[[mods]]\nmodId="create"\ndisplayName="Create"\nversion="0.5.1"\nauthors="simibubi, Kryppers and Zelophed"\ndescription='''\nBuild stuff\n'''`;
    const m = parseModsToml(t, "create-1.20.1-0.5.1.jar")!;
    expect(m).toMatchObject({ modId: "create", name: "Create", version: "0.5.1", license: "MIT" });
    expect(m.authors).toEqual(["simibubi", "Kryppers", "Zelophed"]);
    expect(m.description).toBe("Build stuff");
  });
  it("resolves ${file.jarVersion} via the manifest, then the file name", () => {
    const t = `[[mods]]\nmodId="jei"\nversion="\${file.jarVersion}"`;
    expect(parseModsToml(t, "jei.jar", "Implementation-Version: 15.3.0.4\n")!.version).toBe("15.3.0.4");
    expect(parseModsToml(t, "jei-1.20.1-forge-15.3.0.4.jar")!.version).toBe("15.3.0.4");
    expect(parseModsToml(t, "jei.jar")!.version).toBe("Unknown");
    expect(resolveVersion("1.2.3", undefined, "x.jar")).toBe("1.2.3");
  });
  it("still finds the mod when the TOML is invalid", () => {
    const broken = `modLoader="javafml"\n[[mods]]\nmodId="sloppy"\ndisplayName="Sloppy Mod"\nversion="2.0"\nthis is = = not toml\n`;
    expect(parseModsToml(broken, "sloppy-2.0.jar")).toMatchObject({ modId: "sloppy", name: "Sloppy Mod", version: "2.0" });
  });
  it("returns null when there are no mods", () => {
    expect(parseModsToml('modLoader="javafml"', "x.jar")).toBeNull();
  });
});

describe("other descriptors", () => {
  it("fabric.mod.json (object authors, array license, icon map)", () => {
    const m = parseFabricModJson(JSON.stringify({ id: "sodium", name: "Sodium", version: "0.5.8", authors: [{ name: "JellySquid" }, "x"], license: ["LGPL", "MIT"], icon: { "128": "a.png", "512": "b.png" } }), "s.jar")!;
    expect(m).toMatchObject({ modId: "sodium", authors: ["JellySquid", "x"], license: "LGPL, MIT", logoFile: "b.png" });
    expect(parseFabricModJson("nope", "x.jar")).toBeNull();
  });
  it("quilt.mod.json", () => {
    const m = parseQuiltModJson(JSON.stringify({ quilt_loader: { id: "qm", version: "1.0", metadata: { name: "Q Mod", contributors: { Alice: "Owner" }, license: "MIT" } } }), "q.jar")!;
    expect(m).toMatchObject({ modId: "qm", name: "Q Mod", authors: ["Alice"], license: "MIT" });
  });
  it("mcmod.info array and modList forms", () => {
    expect(parseMcmodInfo('[{"modid":"old","name":"Old","version":"1"}]', "o.jar")!.modId).toBe("old");
    expect(parseMcmodInfo('{"modList":[{"modid":"old2"}]}', "o.jar")!.modId).toBe("old2");
  });
});

describe("JarScanner end to end", () => {
  it("scans a mods folder: neoforge, fabric, quilt-only, broken toml, non-mods", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mced-jars-"));
    const jar = (name: string, files: Record<string, string>) => {
      const z = new AdmZip();
      for (const [n, c] of Object.entries(files)) z.addFile(n, Buffer.from(c));
      z.writeZip(path.join(dir, name));
    };
    jar("neo-1.0.jar", { "META-INF/neoforge.mods.toml": '[[mods]]\nmodId="neo"\nversion="1.0"' });
    jar("fab-2.0.JAR", { "fabric.mod.json": '{"id":"fab","version":"2.0"}' });
    jar("quilt-3.0.jar", { "quilt.mod.json": '{"quilt_loader":{"id":"qq","version":"3.0"}}' });
    jar("broken-4.0.jar", { "META-INF/mods.toml": '[[mods]]\nmodId="brk"\nversion="4.0"\n??' });
    jar("lib.jar", { "random.class": "x" });
    fs.writeFileSync(path.join(dir, "readme.txt"), "x");
    const mods = await new JarScanner().scanModsFolder(dir);
    const byId = Object.fromEntries(mods.map((m) => [m.modId, m]));
    expect(Object.keys(byId).sort()).toEqual(["brk", "fab", "neo", "qq"]);
    expect(byId.neo.loader).toBe("neoforge");
    expect(byId.fab.loader).toBe("fabric");
    expect(byId.qq.loader).toBe("quilt");
    expect(byId.brk.loader).toBe("forge");
  });
});
