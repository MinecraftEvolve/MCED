import AdmZip from "adm-zip";
import path from "path";
import { promises as fs } from "fs";
import { ModMetadata, ModInfo } from "../shared/types/mod.types";
import { loaderFromJarEntries } from "./detection";
import { buildHints, pickLangEntry, parseLangFile, HintMap } from "../shared/langHints";
import { parseModsToml, parseFabricModJson, parseQuiltModJson, parseMcmodInfo } from "./detection/modMetadata";

const SCAN_CONCURRENCY = 12;

export class JarScanner {
  async scanModsFolder(modsFolder: string): Promise<ModInfo[]> {
    const mods: ModInfo[] = [];

    try {
      const files = await fs.readdir(modsFolder);
      const jarFiles = files.filter((f) => f.toLowerCase().endsWith(".jar"));

      // Bounded concurrency: AdmZip loads each jar into memory, so never open hundreds at once.
      const results: (ModInfo | null)[] = new Array(jarFiles.length).fill(null);
      let next = 0;
      const worker = async () => {
        while (next < jarFiles.length) {
          const i = next++;
          try {
            results[i] = await this.extractModMetadata(path.join(modsFolder, jarFiles[i]));
          } catch {
            results[i] = null;
          }
        }
      };
      await Promise.all(Array.from({ length: Math.min(SCAN_CONCURRENCY, jarFiles.length) }, worker));
      mods.push(...results.filter((mod: ModInfo | null): mod is ModInfo => mod !== null));
    } catch (error) {}

    return mods;
  }

  async extractModMetadata(jarPath: string): Promise<ModInfo | null> {
    try {
      const zip = new AdmZip(jarPath);
      const zipEntries = zip.getEntries();

      const text = (name: string): string | undefined =>
        zipEntries.find((e) => e.entryName === name)?.getData().toString("utf-8");
      const fileName = path.basename(jarPath);
      const manifest = text("META-INF/MANIFEST.MF");

      // NeoForge descriptor first (new name), then Forge mods.toml, Fabric, Quilt, legacy mcmod.info
      let metadata: ModMetadata | null = null;
      const neo = text("META-INF/neoforge.mods.toml");
      if (neo) metadata = parseModsToml(neo, fileName, manifest);
      const forge = text("META-INF/mods.toml");
      if (!metadata && forge) metadata = parseModsToml(forge, fileName, manifest);
      const fabric = text("fabric.mod.json");
      if (!metadata && fabric) metadata = parseFabricModJson(fabric, fileName, manifest);
      const quilt = text("quilt.mod.json");
      if (!metadata && quilt) metadata = parseQuiltModJson(quilt, fileName, manifest);
      const legacy = text("mcmod.info");
      if (!metadata && legacy) metadata = parseMcmodInfo(legacy, fileName, manifest);

      if (!metadata) {
        return null;
      }

      // Extract icon if available
      if (metadata.logoFile) {
        const iconData = await this.extractIconFromZip(zip, metadata.logoFile);
        if (iconData) {
          metadata.icon = iconData;
        }
      }

      return {
        ...metadata,
        jarPath,
        configFiles: [],
        loader: this.detectLoader(zipEntries),
      };
    } catch (error) {
      return null;
    }
  }

  private detectLoader(entries: AdmZip.IZipEntry[]): "forge" | "fabric" | "neoforge" | "quilt" {
    return (loaderFromJarEntries(entries.map((e) => e.entryName)) as any) ?? "forge";
  }

  private async extractIconFromZip(zip: AdmZip, iconPath: string): Promise<string | null> {
    try {
      const entry = zip.getEntry(iconPath);
      if (!entry) return null;

      const data = entry.getData();
      // Ensure we're working with a Buffer and convert to base64 string
      const buffer = Buffer.isBuffer(data) ? data : Buffer.from(data);
      const base64 = buffer.toString("base64");
      const ext = path.extname(iconPath).toLowerCase();
      const mimeType =
        ext === ".png"
          ? "image/png"
          : ext === ".jpg" || ext === ".jpeg"
            ? "image/jpeg"
            : "image/png";

      // Return only the string, ensuring no Buffer references remain
      return String(`data:${mimeType};base64,${base64}`);
    } catch (error) {
      return null;
    }
  }

  async extractIcon(jarPath: string, iconPath: string): Promise<string | null> {
    try {
      const zip = new AdmZip(jarPath);
      return await this.extractIconFromZip(zip, iconPath);
    } catch (error) {
      return null;
    }
  }

  /** Setting labels/tooltips from the mod's bundled language file (see shared/langHints). */
  async extractConfigHints(jarPath: string, modId: string): Promise<HintMap> {
    try {
      const zip = new AdmZip(jarPath);
      const names = zip.getEntries().map((e) => e.entryName);
      const entry = pickLangEntry(names, modId);
      if (!entry) return {};
      const data = zip.getEntry(entry)?.getData();
      if (!data || data.length > 4 * 1024 * 1024) return {};
      return buildHints(modId, parseLangFile(data.toString("utf-8"), entry));
    } catch {
      return {};
    }
  }
}
