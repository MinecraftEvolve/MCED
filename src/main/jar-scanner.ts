import AdmZip from "adm-zip";
import path from "path";
import { promises as fs } from "fs";
import { ModMetadata, ModInfo } from "../shared/types/mod.types";
import { loaderFromJarEntries } from "./detection";
import { parseClassAnnotations } from "./detection/classAnnotations";
import { formatForFile } from "../shared/configFormats";
import { normalizeKey, buildHints, pickLangEntry, parseLangFile, HintMap } from "../shared/langHints";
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

  /**
   * Everything a jar can tell us about its settings: language-file labels, default config files it
   * bundles, and ranges/comments declared by config annotations in its classes.
   */
  async extractConfigInfo(jarPath: string, modId: string): Promise<JarConfigInfo> {
    const info: JarConfigInfo = { hints: {}, bundled: [], fields: {} };
    try {
      const zip = new AdmZip(jarPath);
      const entries = zip.getEntries();
      info.hints = await this.extractConfigHints(jarPath, modId);

      // Default config files shipped inside the jar
      for (const e of entries) {
        if (info.bundled.length >= 30) break;
        if (e.isDirectory || e.header.size > 512 * 1024) continue;
        const m = /^(?:config|defaultconfigs)\/(.+)$/.exec(e.entryName);
        if (!m || !formatForFile(m[1])) continue;
        info.bundled.push({ relativePath: m[1], content: e.getData().toString("utf-8") });
      }

      // Annotation-declared ranges / comments (only classes that look config-related)
      let scanned = 0;
      for (const e of entries) {
        if (scanned >= 300) break;
        if (e.isDirectory || !e.entryName.endsWith(".class") || e.header.size > 256 * 1024) continue;
        if (!/config|setting|option/i.test(e.entryName)) continue;
        scanned++;
        for (const f of parseClassAnnotations(e.getData())) {
          const key = normalizeKey(f.name ?? f.field);
          info.fields[key] ??= { min: f.min, max: f.max, comment: f.comment };
        }
      }
    } catch {
      /* unreadable jar: return what we have */
    }
    return info;
  }
}

export interface JarConfigInfo {
  hints: HintMap;
  bundled: { relativePath: string; content: string }[];
  fields: Record<string, { min?: number; max?: number; comment?: string }>;
}
