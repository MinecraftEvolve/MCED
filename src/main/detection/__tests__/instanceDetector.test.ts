import { describe, it, expect, beforeAll } from "vitest";
import fs from "fs";
import os from "os";
import path from "path";
import AdmZip from "adm-zip";
import { InstanceDetector } from "../../instance-detector";

const base = fs.mkdtempSync(path.join(os.tmpdir(), "mced-detect-"));
const mk = (...p: string[]) => fs.mkdirSync(path.join(base, ...p), { recursive: true });
const write = (rel: string, content: string) => {
  fs.mkdirSync(path.dirname(path.join(base, rel)), { recursive: true });
  fs.writeFileSync(path.join(base, rel), content);
};
const jar = (rel: string, files: Record<string, string>) => {
  const z = new AdmZip();
  for (const [n, c] of Object.entries(files)) z.addFile(n, Buffer.from(c));
  fs.mkdirSync(path.dirname(path.join(base, rel)), { recursive: true });
  z.writeZip(path.join(base, rel));
};
const detect = (rel: string) => new InstanceDetector().detectInstance(path.join(base, rel));

beforeAll(() => {
  // Prism instance using the newer "minecraft/" folder + NeoForge
  mk("prism/minecraft/mods"); mk("prism/minecraft/config");
  write("prism/mmc-pack.json", JSON.stringify({ components: [{ uid: "net.minecraft", version: "1.21.1" }, { uid: "net.neoforged", version: "21.1.5" }] }));
  jar("prism/minecraft/mods/a.jar", { "META-INF/neoforge.mods.toml": 'modId="a"' });

  // User selects the minecraft/ folder of that instance instead of the root
  // (same fixture, different entry point)

  // CurseForge instance with .minecraft-less layout
  mk("cf/mods"); mk("cf/config"); mk("cf/defaultconfigs");
  write("cf/minecraftinstance.json", JSON.stringify({ gameVersion: "1.20.1", baseModLoader: { name: "forge-47.2.0", forgeVersion: "47.2.0" } }));

  // Server pack: no launcher files, only libraries + jars
  mk("server/mods"); mk("server/config");
  mk("server/libraries/net/neoforged/neoforge/21.1.5");
  jar("server/mods/b.jar", { "META-INF/neoforge.mods.toml": 'modId="b"' });

  // Plain folder of mods, nothing else: infer from jars
  mk("bare/mods");
  const mods = (n: string) => `[[mods]]\nmodId="${n}"\n[[dependencies.${n}]]\nmodId="minecraft"\nversionRange="[1.19.2,1.20)"\n`;
  jar("bare/mods/x-0.5.1.jar", { "META-INF/mods.toml": mods("x") });
  jar("bare/mods/y-1.2.jar", { "META-INF/mods.toml": mods("y") });

  // Fabric instance, no metadata
  mk("fab/mods");
  jar("fab/mods/f.jar", { "fabric.mod.json": JSON.stringify({ id: "f", depends: { minecraft: "~1.20.1" } }) });

  // Vanilla-launcher layout
  mk("vanilla/.minecraft/versions/1.20.1-forge-47.2.0"); mk("vanilla/.minecraft/mods");

  // Empty
  mk("empty");
});

describe("InstanceDetector", () => {
  it("finds the minecraft/ game folder and NeoForge (not Forge) for Prism", async () => {
    const i = await detect("prism");
    expect(i.modsFolder).toBe(path.join(base, "prism/minecraft/mods"));
    expect(i.minecraftVersion).toBe("1.21.1");
    expect(i.loader).toEqual({ type: "neoforge", version: "21.1.5" });
    expect(i.totalMods).toBe(1);
  });
  it("works when the game folder itself is selected", async () => {
    const i = await detect("prism/minecraft");
    expect(i.minecraftVersion).toBe("1.21.1");
    expect(i.loader.type).toBe("neoforge");
    expect(i.launcher).toBe("multimc");
  });
  it("reads CurseForge instances", async () => {
    const i = await detect("cf");
    expect(i).toMatchObject({ minecraftVersion: "1.20.1", loader: { type: "forge", version: "47.2.0" } });
    expect(i.defaultConfigsFolder).toBe(path.join(base, "cf/defaultconfigs"));
  });
  it("detects server packs from libraries/", async () => {
    const i = await detect("server");
    expect(i).toMatchObject({ minecraftVersion: "1.21.1", loader: { type: "neoforge", version: "21.1.5" } });
  });
  it("infers from mod metadata, not mod versions in file names", async () => {
    const i = await detect("bare");
    expect(i.minecraftVersion).toBe("1.19.2");
    expect(i.loader.type).toBe("forge");
    const f = await detect("fab");
    expect(f.minecraftVersion).toBe("1.20.1");
    expect(f.loader.type).toBe("fabric");
  });
  it("parses vanilla launcher version ids", async () => {
    const i = await detect("vanilla");
    expect(i).toMatchObject({ minecraftVersion: "1.20.1", loader: { type: "forge", version: "47.2.0" } });
  });
  it("falls back gracefully", async () => {
    const i = await detect("empty");
    expect(i.minecraftVersion).toBe("Unknown");
    expect(i.loader.type).toBe("vanilla");
  });
});
