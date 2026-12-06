import { promises as fs } from "fs";
import path from "path";
import AdmZip from "adm-zip";
import { MinecraftInstance, LoaderInfo, ModpackInfo } from "../shared/types/instance.types";
import {
  Detected,
  isMinecraftVersion,
  loaderFromJarEntries,
  loaderFromLibraryPaths,
  minecraftFromModsToml,
  minecraftFromRange,
  parseAtLauncher,
  parseCurseForgeInstance,
  parseCurseForgeManifest,
  parseFtb,
  parseGdLauncher,
  parseMmcPack,
  parseModrinthIndex,
  parseModrinthProfile,
  parseVersionId,
  vote,
  LoaderType,
} from "./detection";

const GAME_DIR_NAMES = [".minecraft", "minecraft"];
const MAX_JARS_SAMPLED = 40;

export class InstanceDetector {
  async detectInstance(instancePath: string): Promise<MinecraftInstance> {
    const name = path.basename(instancePath);
    const { gameDir, metaDirs } = await this.resolveDirs(instancePath);

    const modsFolder = path.join(gameDir, "mods");
    const configFolder = path.join(gameDir, "config");
    const defaultConfigsFolder = (await this.folderExists(path.join(gameDir, "defaultconfigs")))
      ? path.join(gameDir, "defaultconfigs")
      : undefined;
    const serverConfigFolder = await this.findServerConfigFolder(gameDir);

    const { mc, loader } = await this.detectVersionAndLoader(instancePath, gameDir, metaDirs, modsFolder);
    let modpack: ModpackInfo | undefined;
    let launcher: string | undefined;
    for (const dir of metaDirs) {
      modpack = modpack ?? (await this.detectModpack(dir));
      launcher = launcher ?? (await this.detectLauncher(dir));
    }

    let totalMods = 0;
    try {
      if (await this.folderExists(modsFolder)) {
        const files = await fs.readdir(modsFolder);
        totalMods = files.filter((f) => f.toLowerCase().endsWith(".jar")).length;
      }
    } catch {}

    return {
      path: instancePath,
      name,
      minecraftVersion: mc,
      loader,
      launcher,
      modpack,
      modsFolder,
      configFolder,
      defaultConfigsFolder,
      serverConfigFolder,
      totalMods,
      lastAccessed: Date.now(),
    };
  }

  /**
   * Work out where the game files live and where launcher metadata can be found.
   * Handles: instance root with ".minecraft/" or "minecraft/" (Prism/MultiMC), the game folder
   * itself being selected, and flat server-style layouts.
   */
  private async resolveDirs(instancePath: string): Promise<{ gameDir: string; metaDirs: string[] }> {
    const metaDirs = [instancePath];
    if (GAME_DIR_NAMES.includes(path.basename(instancePath).toLowerCase())) {
      metaDirs.push(path.dirname(instancePath));
    }
    const looksLikeGameDir = async (d: string) =>
      (await this.folderExists(path.join(d, "mods"))) ||
      (await this.folderExists(path.join(d, "config"))) ||
      (await this.folderExists(path.join(d, "saves")));

    for (const base of metaDirs) {
      for (const sub of GAME_DIR_NAMES) {
        const d = path.join(base, sub);
        if (await this.folderExists(d) && (await looksLikeGameDir(d))) return { gameDir: d, metaDirs };
      }
      if (await looksLikeGameDir(base)) return { gameDir: base, metaDirs };
    }
    // Nothing recognisable: prefer an existing .minecraft/minecraft, else the root itself.
    for (const sub of GAME_DIR_NAMES) {
      const d = path.join(instancePath, sub);
      if (await this.folderExists(d)) return { gameDir: d, metaDirs };
    }
    return { gameDir: instancePath, metaDirs };
  }

  private async findServerConfigFolder(gameDir: string): Promise<string | undefined> {
    const saves = path.join(gameDir, "saves");
    if (await this.folderExists(saves)) {
      try {
        for (const world of await fs.readdir(saves)) {
          const d = path.join(saves, world, "serverconfig");
          if (await this.folderExists(d)) return d;
        }
      } catch {}
    }
    // Dedicated servers keep it inside the world folder too (world/serverconfig)
    try {
      for (const entry of await fs.readdir(gameDir, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue;
        const d = path.join(gameDir, entry.name, "serverconfig");
        if (entry.name !== "serverconfig" && (await this.folderExists(d))) return d;
      }
    } catch {}
    const root = path.join(gameDir, "serverconfig");
    return (await this.folderExists(root)) ? root : undefined;
  }

  private async folderExists(folderPath: string): Promise<boolean> {
    try {
      return (await fs.stat(folderPath)).isDirectory();
    } catch {
      return false;
    }
  }

  private async readJson(filePath: string): Promise<any | null> {
    try {
      const text = await fs.readFile(filePath, "utf-8");
      return JSON.parse(text.replace(/^\uFEFF/, ""));
    } catch {
      return null;
    }
  }

  /** Combine every available source; earlier sources win, later ones fill gaps. */
  private async detectVersionAndLoader(
    instancePath: string,
    gameDir: string,
    metaDirs: string[],
    modsFolder: string
  ): Promise<{ mc: string; loader: LoaderInfo }> {
    let mc: string | undefined;
    let loader: LoaderInfo | undefined;
    const merge = (d: Detected | null | undefined) => {
      if (!d) return;
      if (!mc && d.mc && isMinecraftVersion(d.mc)) mc = d.mc;
      if (d.loader && (!loader || (loader.version === "Unknown" && d.loader.type === loader.type && d.loader.version !== "Unknown"))) {
        loader = d.loader;
      }
    };
    const done = () => !!mc && !!loader && loader.version !== "Unknown";

    // 1. Launcher metadata files
    for (const dir of metaDirs) {
      const j = (f: string) => this.readJson(path.join(dir, f));
      const mmc = await j("mmc-pack.json");
      if (mmc) merge(parseMmcPack(mmc));
      const cfInst = await j("minecraftinstance.json");
      if (cfInst) merge(parseCurseForgeInstance(cfInst));
      const cfManifest = await j("manifest.json");
      if (cfManifest?.minecraft) merge(parseCurseForgeManifest(cfManifest));
      const mr = await j("modrinth.index.json");
      if (mr) merge(parseModrinthIndex(mr));
      const inst = await j("instance.json");
      if (inst) merge(inst.launcher ? parseAtLauncher(inst) : parseFtb(inst));
      const gd = await j("config.json");
      if (gd && (gd.loader || gd.modloader)) merge(parseGdLauncher(gd));
      const ftb = await j("modpack.json");
      if (ftb) merge(parseFtb(ftb));
      const profile = await this.readJson(
        path.join(dir, "..", path.basename(dir).replace(/\s+\d+\.\d+\.\d+$/, ""), "profile.json")
      );
      if (profile) merge(parseModrinthProfile(profile));
      if (!mc) {
        try {
          const cfg = await fs.readFile(path.join(dir, "instance.cfg"), "utf-8");
          const m = cfg.match(/IntendedVersion=(.+)/);
          if (m && isMinecraftVersion(m[1].trim())) mc = m[1].trim();
        } catch {}
      }
    }
    if (done()) return { mc: mc!, loader: loader! };

    // 2. Vanilla-launcher style versions/ folder and server-pack libraries/
    for (const base of [gameDir, ...metaDirs]) {
      try {
        const versions = (await fs.readdir(path.join(base, "versions"), { withFileTypes: true }))
          .filter((e) => e.isDirectory())
          .map((e) => e.name);
        const parsed = versions.map(parseVersionId).filter((d) => d.mc || d.loader);
        const withLoader = parsed.find((d) => d.loader);
        merge(withLoader ?? parsed[0]);
        if (withLoader && !mc) merge({ mc: parsed.find((d) => d.mc)?.mc });
      } catch {}
      try {
        merge(loaderFromLibraryPaths(await this.listLibraryLoaders(path.join(base, "libraries"))));
      } catch {}
    }
    if (done()) return { mc: mc!, loader: loader! };

    // 3. Inspect the mods themselves
    const jars = await this.inspectJars(modsFolder);
    if (!loader && jars.loader) loader = { type: jars.loader, version: "Unknown" };
    if (!mc && jars.mc) mc = jars.mc;

    return { mc: mc ?? "Unknown", loader: loader ?? { type: "vanilla", version: "Unknown" } };
  }

  /** Relative "group/artifact/version" paths for the loader libraries we recognise. */
  private async listLibraryLoaders(libDir: string): Promise<string[]> {
    const out: string[] = [];
    const targets = [
      "net/neoforged/neoforge",
      "net/minecraftforge/forge",
      "org/quiltmc/quilt-loader",
      "net/fabricmc/fabric-loader",
    ];
    for (const t of targets) {
      try {
        for (const e of await fs.readdir(path.join(libDir, t), { withFileTypes: true })) {
          if (e.isDirectory()) out.push(`${t}/${e.name}`);
        }
      } catch {}
    }
    return out;
  }

  /**
   * Sample mod jars: majority vote on loader type and on the Minecraft version they declare
   * (mods.toml dependency range, fabric.mod.json `depends.minecraft`, quilt `depends`).
   */
  private async inspectJars(modsFolder: string): Promise<{ loader?: Exclude<LoaderType, "vanilla">; mc?: string }> {
    let files: string[] = [];
    try {
      files = (await fs.readdir(modsFolder)).filter((f) => f.toLowerCase().endsWith(".jar")).slice(0, MAX_JARS_SAMPLED);
    } catch {
      return {};
    }
    const loaders: Exclude<LoaderType, "vanilla">[] = [];
    const versions: string[] = [];
    for (const file of files) {
      try {
        const zip = new AdmZip(path.join(modsFolder, file));
        const names = new Set(zip.getEntries().map((e) => e.entryName));
        const type = loaderFromJarEntries(names);
        if (!type) continue;
        loaders.push(type as Exclude<LoaderType, "vanilla">);

        let mcVersion: string | undefined;
        if (names.has("META-INF/neoforge.mods.toml") || names.has("META-INF/mods.toml")) {
          const entry = zip.getEntry("META-INF/neoforge.mods.toml") ?? zip.getEntry("META-INF/mods.toml");
          mcVersion = minecraftFromModsToml(entry!.getData().toString("utf-8"));
        } else if (names.has("fabric.mod.json") || names.has("quilt.mod.json")) {
          const entry = zip.getEntry("fabric.mod.json") ?? zip.getEntry("quilt.mod.json");
          const json = JSON.parse(entry!.getData().toString("utf-8").replace(/^\uFEFF/, ""));
          const dep = json.depends?.minecraft ?? json.quilt_loader?.depends?.find?.((d: any) => d?.id === "minecraft")?.versions;
          mcVersion = minecraftFromRange(Array.isArray(dep) ? dep.join(" ") : typeof dep === "object" ? JSON.stringify(dep) : dep);
        }
        if (mcVersion) versions.push(mcVersion);
      } catch {
        /* corrupt jar: ignore */
      }
    }
    // Libraries bundle both fabric & quilt entries; fabric/quilt/forge/neoforge jars are rarely mixed.
    return { loader: vote(loaders), mc: vote(versions) };
  }

  private async detectModpack(instancePath: string): Promise<ModpackInfo | undefined> {
    // Try Modrinth profile.json (Modrinth Launcher)
    const instanceBaseName = path.basename(instancePath).replace(/\s+\d+\.\d+\.\d+$/, "");
    const modrinthProfile = path.join(instancePath, "..", instanceBaseName, "profile.json");
    if (await this.fileExists(modrinthProfile)) {
      try {
        const content = await fs.readFile(modrinthProfile, "utf-8");
        const json = JSON.parse(content);
        return {
          source: "modrinth",
          name: json.name || instanceBaseName,
          version: json.linked_data?.version_id || json.game_version || "Unknown",
        };
      } catch (error) {}
    }

    // Try manifest.json (CurseForge)
    const manifest = path.join(instancePath, "manifest.json");
    if (await this.fileExists(manifest)) {
      try {
        const content = await fs.readFile(manifest, "utf-8");
        const json = JSON.parse(content);
        return {
          source: "curseforge",
          name: json.name || "Unknown",
          version: json.version,
          author: json.author,
          projectId: json.projectID,
        };
      } catch (error) {}
    }

    // Try modrinth.index.json (Modrinth modpack format)
    const modrinthIndex = path.join(instancePath, "modrinth.index.json");
    if (await this.fileExists(modrinthIndex)) {
      try {
        const content = await fs.readFile(modrinthIndex, "utf-8");
        const json = JSON.parse(content);
        return {
          source: "modrinth",
          name: json.name || "Unknown",
          version: json.versionId,
        };
      } catch (error) {}
    }

    // Try instance.json (ATLauncher)
    const atlauncherInstance = path.join(instancePath, "instance.json");
    if (await this.fileExists(atlauncherInstance)) {
      try {
        const content = await fs.readFile(atlauncherInstance, "utf-8");
        const json = JSON.parse(content);
        return {
          source: "atlauncher",
          name: json.launcher?.name || json.name || "Unknown",
          version: json.launcher?.version || json.id,
        };
      } catch (error) {}
    }

    // Try config.json (GDLauncher)
    const gdlauncherConfig = path.join(instancePath, "config.json");
    if (await this.fileExists(gdlauncherConfig)) {
      try {
        const content = await fs.readFile(gdlauncherConfig, "utf-8");
        const json = JSON.parse(content);
        if (json.loader || json.modloader) {
          return {
            source: "gdlauncher",
            name: json.name || path.basename(instancePath),
            version: json.version,
          };
        }
      } catch (error) {}
    }

    // Try modpack.json (FTB App)
    const ftbModpack = path.join(instancePath, "modpack.json");
    if (await this.fileExists(ftbModpack)) {
      try {
        const content = await fs.readFile(ftbModpack, "utf-8");
        const json = JSON.parse(content);
        return {
          source: "ftb",
          name: json.name || "Unknown",
          version: json.version,
          author: json.author,
        };
      } catch (error) {}
    }

    // Try modpack/manifest.json (FTB Legacy)
    const ftbLegacyManifest = path.join(instancePath, "modpack", "manifest.json");
    if (await this.fileExists(ftbLegacyManifest)) {
      try {
        const content = await fs.readFile(ftbLegacyManifest, "utf-8");
        const json = JSON.parse(content);
        return {
          source: "ftb",
          name: json.name || "Unknown",
          version: json.version,
        };
      } catch (error) {}
    }

    // Try bin/modpack.jar (Technic/Tekkit)
    const technicModpack = path.join(instancePath, "bin", "modpack.jar");
    if (await this.fileExists(technicModpack)) {
      const instanceName = path.basename(instancePath);
      return {
        source: "technic",
        name: instanceName,
      };
    }

    // Try version.json (Technic Platform)
    const technicVersion = path.join(instancePath, "version.json");
    if (await this.fileExists(technicVersion)) {
      try {
        const content = await fs.readFile(technicVersion, "utf-8");
        const json = JSON.parse(content);
        if (json.modpacks || json.solder || json.displayName) {
          return {
            source: "technic",
            name: json.displayName || path.basename(instancePath),
            version: json.version,
          };
        }
      } catch (error) {}
    }

    // Check if it's MultiMC/Prism based on folder structure
    const mmcPack = path.join(instancePath, "mmc-pack.json");
    if (await this.fileExists(mmcPack)) {
      const instanceName = path.basename(instancePath);
      return {
        source: instancePath.includes("PrismLauncher") ? "prism" : "multimc",
        name: instanceName,
      };
    }

    // Check for Vanilla Minecraft Launcher
    const vanillaVersionJson = path.join(instancePath, ".minecraft", "versions");
    if (await this.folderExists(vanillaVersionJson)) {
      try {
        const versions = await fs.readdir(vanillaVersionJson);
        if (versions.length > 0) {
          return {
            source: "vanilla",
            name: "Minecraft",
            version: versions[0],
          };
        }
      } catch (error) {}
    }

    // Check if it's in Modrinth launcher directory
    if (instancePath.includes("ModrinthApp")) {
      const instanceName = path.basename(instancePath);
      return {
        source: "modrinth",
        name: instanceName.replace(/\s+\d+\.\d+\.\d+$/, ""),
        version: instanceName.match(/(\d+\.\d+\.\d+)$/)?.[1],
      };
    }

    // Check if it's in ATLauncher directory
    if (instancePath.includes("ATLauncher")) {
      const instanceName = path.basename(instancePath);
      return {
        source: "atlauncher",
        name: instanceName,
      };
    }

    // Check if it's in GDLauncher directory
    if (instancePath.includes("gdlauncher") || instancePath.includes("GDLauncher")) {
      const instanceName = path.basename(instancePath);
      return {
        source: "gdlauncher",
        name: instanceName,
      };
    }

    // Check if it's in FTB directory
    if (instancePath.includes("FTBApp") || instancePath.includes("FeedTheBeast")) {
      const instanceName = path.basename(instancePath);
      return {
        source: "ftb",
        name: instanceName,
      };
    }

    // Check if it's in Technic directory
    if (instancePath.includes("technic") || instancePath.includes("Technic")) {
      const instanceName = path.basename(instancePath);
      return {
        source: "technic",
        name: instanceName,
      };
    }

    return undefined;
  }

  private async detectLauncher(instancePath: string): Promise<string | undefined> {
    // Check for .curseclient file (CurseForge)
    const curseclientFile = path.join(instancePath, ".curseclient");
    if (await this.fileExists(curseclientFile)) {
      return "curseforge";
    }

    // Check for Modrinth database in parent directories
    try {
      const parentPath = path.dirname(instancePath);
      const grandParentPath = path.dirname(parentPath);
      const modrinthDb = path.join(grandParentPath, "app.db");
      if (await this.fileExists(modrinthDb)) {
        return "modrinth";
      }
    } catch (error) {}

    // Check for mmc-pack.json (MultiMC/Prism)
    const mmcPack = path.join(instancePath, "mmc-pack.json");
    if (await this.fileExists(mmcPack)) {
      // Check if it's Prism or MultiMC by looking at parent path
      const parentPath = path.dirname(instancePath);
      if (parentPath.toLowerCase().includes("prism")) {
        return "prism";
      }
      return "multimc";
    }

    // Check for instance.json (ATLauncher)
    const atlauncherInstance = path.join(instancePath, "instance.json");
    if (await this.fileExists(atlauncherInstance)) {
      return "atlauncher";
    }

    // Check for config.json (GDLauncher)
    const gdlauncherConfig = path.join(instancePath, "config.json");
    if (await this.fileExists(gdlauncherConfig)) {
      return "gdlauncher";
    }

    // Check for pack.toml (Packwiz)
    const packwizToml = path.join(instancePath, "pack.toml");
    if (await this.fileExists(packwizToml)) {
      return "packwiz";
    }

    return undefined;
  }

  private async fileExists(filePath: string): Promise<boolean> {
    try {
      const stats = await fs.stat(filePath);
      return stats.isFile();
    } catch {
      return false;
    }
  }
}
