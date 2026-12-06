import { describe, it, expect } from "vitest";
import {
  loaderFromName, parseVersionId, parseLoaderId, parseMmcPack, parseCurseForgeInstance, parseCurseForgeManifest,
  parseModrinthIndex, parseModrinthProfile, parseAtLauncher, parseGdLauncher, parseFtb, neoForgeToMinecraft,
  minecraftFromModsToml, minecraftFromRange, loaderFromJarEntries, loaderFromLibraryPaths, vote, versionFromFileName,
  isMinecraftVersion,
} from "../index";

describe("loaderFromName", () => {
  it("checks neoforge before forge", () => {
    expect(loaderFromName("NeoForge")).toBe("neoforge");
    expect(loaderFromName("net.neoforged")).toBe("neoforge");
    expect(loaderFromName("neoforge-21.1.5")).toBe("neoforge");
    expect(loaderFromName("forge-47.2.0")).toBe("forge");
    expect(loaderFromName("net.minecraftforge")).toBe("forge");
    expect(loaderFromName("org.quiltmc.quilt-loader")).toBe("quilt");
    expect(loaderFromName("LegacyFabric")).toBe("fabric");
    expect(loaderFromName("vanilla")).toBeNull();
    expect(loaderFromName(undefined)).toBeNull();
  });
});

describe("parseVersionId", () => {
  it("handles loader version ids", () => {
    expect(parseVersionId("1.20.1-forge-47.2.0")).toEqual({ mc: "1.20.1", loader: { type: "forge", version: "47.2.0" } });
    expect(parseVersionId("1.12.2-forge1.12.2-14.23.5.2860")).toEqual({ mc: "1.12.2", loader: { type: "forge", version: "14.23.5.2860" } });
    expect(parseVersionId("neoforge-21.1.5")).toEqual({ mc: "1.21.1", loader: { type: "neoforge", version: "21.1.5" } });
    expect(parseVersionId("fabric-loader-0.15.11-1.20.1")).toEqual({ mc: "1.20.1", loader: { type: "fabric", version: "0.15.11" } });
    expect(parseVersionId("quilt-loader-0.26.0-1.20.1")).toEqual({ mc: "1.20.1", loader: { type: "quilt", version: "0.26.0" } });
    expect(parseVersionId("1.19.2")).toEqual({ mc: "1.19.2" });
    expect(parseVersionId("24w14a")).toEqual({ mc: "24w14a" });
    expect(parseVersionId("garbage")).toEqual({});
  });
  it("maps NeoForge versions to Minecraft versions", () => {
    expect(neoForgeToMinecraft("21.1.5")).toBe("1.21.1");
    expect(neoForgeToMinecraft("20.4.237")).toBe("1.20.4");
    expect(neoForgeToMinecraft("21.0.167")).toBe("1.21");
    expect(neoForgeToMinecraft("47.1.0")).toBeUndefined();
  });
  it("validates minecraft versions", () => {
    for (const v of ["1.20.1", "1.21", "1.16.5", "24w14a", "1.20-pre1"]) expect(isMinecraftVersion(v)).toBe(true);
    for (const v of ["0.5.1", "47.2.0", "", "latest", 5]) expect(isMinecraftVersion(v as any)).toBe(false);
  });
});

describe("launcher metadata", () => {
  it("mmc-pack (forge, neoforge, fabric, quilt)", () => {
    const pack = (uid: string, v = "1.0") => ({ components: [{ uid: "net.minecraft", version: "1.20.1" }, { uid, version: v }] });
    expect(parseMmcPack(pack("net.minecraftforge", "47.2.0"))).toEqual({ mc: "1.20.1", loader: { type: "forge", version: "47.2.0" } });
    expect(parseMmcPack(pack("net.neoforged", "21.1.5")).loader?.type).toBe("neoforge");
    expect(parseMmcPack(pack("net.fabricmc.fabric-loader", "0.15.11")).loader?.type).toBe("fabric");
    expect(parseMmcPack(pack("org.quiltmc.quilt-loader", "0.26.0")).loader?.type).toBe("quilt");
    expect(parseMmcPack({}).loader).toBeUndefined();
  });
  it("curseforge instance + manifest", () => {
    expect(parseCurseForgeInstance({ gameVersion: "1.20.1", baseModLoader: { name: "forge-47.2.0", forgeVersion: "47.2.0" } }))
      .toEqual({ mc: "1.20.1", loader: { type: "forge", version: "47.2.0" } });
    expect(parseCurseForgeInstance({ gameVersion: "1.21.1", baseModLoader: { name: "neoforge-21.1.5", neoForgeVersion: "21.1.5" } }).loader)
      .toEqual({ type: "neoforge", version: "21.1.5" });
    expect(parseCurseForgeManifest({ minecraft: { version: "1.21.1", modLoaders: [{ id: "neoforge-21.1.5", primary: true }] } }))
      .toEqual({ mc: "1.21.1", loader: { type: "neoforge", version: "21.1.5" } });
    expect(parseCurseForgeManifest({ minecraft: { version: "1.20.1", modLoaders: [{ id: "fabric-0.15.11" }] } }).loader?.type).toBe("fabric");
  });
  it("modrinth index/profile", () => {
    expect(parseModrinthIndex({ dependencies: { minecraft: "1.20.1", "fabric-loader": "0.15.11" } }))
      .toEqual({ mc: "1.20.1", loader: { type: "fabric", version: "0.15.11" } });
    expect(parseModrinthIndex({ dependencies: { minecraft: "1.21.1", neoforge: "21.1.5" } }).loader?.type).toBe("neoforge");
    expect(parseModrinthProfile({ game_version: "1.20.1", loader: "NeoForge", loader_version: "x" }).loader?.type).toBe("neoforge");
  });
  it("atlauncher / gdlauncher / ftb", () => {
    expect(parseAtLauncher({ id: "1.20.1", launcher: { loaderVersion: { type: "NeoForge", version: "21.1.5" } } }).loader?.type).toBe("neoforge");
    expect(parseGdLauncher({ loader: { loaderType: "fabric", mcVersion: "1.20.1", loaderVersion: "0.15.11" } }))
      .toEqual({ mc: "1.20.1", loader: { type: "fabric", version: "0.15.11" } });
    expect(parseGdLauncher({ loader: "neoforge", loaderVersion: "21.1.5", mcVersion: "1.21.1" }).loader?.type).toBe("neoforge");
    expect(parseFtb({ mcVersion: "1.20.1", modLoader: "NeoForge", modLoaderVersion: "47" }).loader?.type).toBe("neoforge");
  });
});

describe("mod / filesystem hints", () => {
  it("reads the minecraft dependency from mods.toml", () => {
    const toml = `modLoader="javafml"\nloaderVersion="[47,)"\n[[mods]]\nmodId="x"\n[[dependencies.x]]\nmodId="forge"\nversionRange="[47,)"\n[[dependencies.x]]\nmodId="minecraft"\nmandatory=true\nversionRange="[1.20.1,1.21)"\nside="BOTH"\n`;
    expect(minecraftFromModsToml(toml)).toBe("1.20.1");
    expect(minecraftFromRange("[1.21.1]")).toBe("1.21.1");
    expect(minecraftFromRange("[47,)")).toBeUndefined();
  });
  it("detects loader from jar entries (neoforge wins)", () => {
    expect(loaderFromJarEntries(["META-INF/mods.toml"])).toBe("forge");
    expect(loaderFromJarEntries(["META-INF/mods.toml", "META-INF/neoforge.mods.toml"])).toBe("neoforge");
    expect(loaderFromJarEntries(["fabric.mod.json"])).toBe("fabric");
    expect(loaderFromJarEntries(["quilt.mod.json", "fabric.mod.json"])).toBe("quilt");
    expect(loaderFromJarEntries(["random.class"])).toBeNull();
  });
  it("detects from library paths (server packs)", () => {
    expect(loaderFromLibraryPaths(["net/neoforged/neoforge/21.1.5"])).toEqual({ mc: "1.21.1", loader: { type: "neoforge", version: "21.1.5" } });
    expect(loaderFromLibraryPaths(["net/minecraftforge/forge/1.20.1-47.2.0"])).toEqual({ mc: "1.20.1", loader: { type: "forge", version: "47.2.0" } });
    expect(loaderFromLibraryPaths(["com/google/guava"])).toEqual({});
  });
  it("votes and extracts file name versions", () => {
    expect(vote(["a", "b", "b"])).toBe("b");
    expect(vote([])).toBeUndefined();
    expect(versionFromFileName("create-1.20.1-0.5.1.f.jar")).toBe("0.5.1.f");
    expect(versionFromFileName("jei-1.20.1-forge-15.3.0.4.jar")).toBe("15.3.0.4");
    expect(versionFromFileName("nothing.jar")).toBeUndefined();
  });
});
