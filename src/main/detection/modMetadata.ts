import TOML from "@iarna/toml";
import path from "path";
import { ModMetadata } from "../../shared/types/mod.types";
import { versionFromFileName } from "./index";

/** Pure parsers for mod descriptor files (testable without touching zips). */

const SYSTEM_MODS = new Set(["forge", "minecraft", "fml", "neoforge", "javafml", "forge_version_check"]);

const norm = (s: string) => s.toLowerCase().replace(/[-_]/g, "").replace(/\d+.*$/, "");

function toAuthors(a: unknown): string[] | undefined {
  if (!a) return undefined;
  if (typeof a === "string") {
    // Forge allows "A, B and C" in a single string
    const parts = a.split(/\s*(?:,|&|\band\b)\s*/i).filter(Boolean);
    return parts.length ? parts : [a];
  }
  if (Array.isArray(a)) {
    const out = a
      .map((x) => (typeof x === "string" ? x : x && typeof x === "object" ? (x as any).name : undefined))
      .filter((x): x is string => typeof x === "string" && x.length > 0);
    return out.length ? out : undefined;
  }
  return undefined;
}

/** Resolve `${file.jarVersion}`-style placeholders using the manifest, then the jar file name. */
export function resolveVersion(version: unknown, manifestText: string | undefined, jarFileName: string): string {
  const v = typeof version === "string" ? version.trim() : "";
  if (v && !v.includes("${")) return v;
  const impl = manifestText?.match(/^Implementation-Version:\s*(.+?)\s*$/im)?.[1];
  if (impl && !impl.includes("${")) return impl;
  return versionFromFileName(jarFileName) ?? "Unknown";
}

/** Choose the real mod among a jar's [[mods]] entries (skips forge/minecraft, prefers file-name match). */
export function pickBestModEntry(mods: any[], jarFileName: string): any {
  const real = mods.filter((m) => m?.modId && !SYSTEM_MODS.has(String(m.modId).toLowerCase()));
  const candidates = real.length ? real : mods;
  if (candidates.length === 1) return candidates[0];
  const jarBase = norm(path.basename(jarFileName, path.extname(jarFileName)));
  return (
    candidates.find((m) => {
      const id = norm(String(m.modId ?? ""));
      return id && (jarBase.startsWith(id) || id.startsWith(jarBase));
    }) ?? candidates[0]
  );
}

/** Lenient extraction when the TOML is invalid (very common in the wild). */
function regexModsToml(text: string): any[] {
  const mods: any[] = [];
  const blocks = text.split(/^\s*\[\[\s*mods\s*\]\]/m).slice(1);
  for (const raw of blocks) {
    const block = raw.split(/^\s*\[\[?/m)[0];
    const get = (k: string) => block.match(new RegExp(`^\\s*${k}\\s*=\\s*["']([^"'\\n]*)["']`, "m"))?.[1];
    const modId = get("modId");
    if (!modId) continue;
    mods.push({
      modId,
      displayName: get("displayName"),
      version: get("version"),
      displayURL: get("displayURL"),
      authors: get("authors"),
      logoFile: get("logoFile"),
      credits: get("credits"),
    });
  }
  return mods;
}

export function parseModsToml(text: string, jarFileName: string, manifestText?: string): ModMetadata | null {
  let mods: any[] = [];
  let license: string | undefined;
  try {
    const parsed: any = TOML.parse(text);
    if (Array.isArray(parsed.mods)) mods = parsed.mods;
    license = typeof parsed.license === "string" ? parsed.license : undefined;
  } catch {
    mods = regexModsToml(text);
    license = text.match(/^\s*license\s*=\s*["']([^"'\n]*)["']/m)?.[1];
  }
  if (mods.length === 0) return null;
  const mod = pickBestModEntry(mods, jarFileName);
  return {
    modId: String(mod.modId || "unknown"),
    name: String(mod.displayName || mod.modId || "Unknown Mod"),
    version: resolveVersion(mod.version, manifestText, jarFileName),
    description: typeof mod.description === "string" ? mod.description.trim() : undefined,
    authors: toAuthors(mod.authors),
    homepage: mod.displayURL,
    logoFile: mod.logoFile || "logo.png",
    credits: mod.credits,
    license,
  };
}

export function parseFabricModJson(text: string, jarFileName: string, manifestText?: string): ModMetadata | null {
  try {
    const mod = JSON.parse(text.replace(/^\uFEFF/, ""));
    if (!mod || typeof mod !== "object" || !mod.id) return null;
    const icon = typeof mod.icon === "string" ? mod.icon : mod.icon && typeof mod.icon === "object" ? (Object.values(mod.icon).pop() as string) : undefined;
    return {
      modId: String(mod.id),
      name: String(mod.name || mod.id),
      version: resolveVersion(mod.version, manifestText, jarFileName),
      description: mod.description,
      authors: toAuthors(mod.authors),
      homepage: mod.contact?.homepage,
      sources: mod.contact?.sources,
      issueTracker: mod.contact?.issues,
      license: Array.isArray(mod.license) ? mod.license.join(", ") : mod.license,
      logoFile: icon,
    };
  } catch {
    return null;
  }
}

export function parseQuiltModJson(text: string, jarFileName: string, manifestText?: string): ModMetadata | null {
  try {
    const root = JSON.parse(text.replace(/^\uFEFF/, ""));
    const q = root?.quilt_loader;
    if (!q?.id) return null;
    const meta = q.metadata ?? {};
    const authors = meta.contributors && typeof meta.contributors === "object" && !Array.isArray(meta.contributors) ? Object.keys(meta.contributors) : toAuthors(meta.contributors);
    return {
      modId: String(q.id),
      name: String(meta.name || q.id),
      version: resolveVersion(q.version, manifestText, jarFileName),
      description: meta.description,
      authors,
      homepage: meta.contact?.homepage,
      sources: meta.contact?.sources,
      issueTracker: meta.contact?.issues,
      license: typeof meta.license === "string" ? meta.license : Array.isArray(meta.license) ? meta.license.map((l: any) => l?.id ?? l).join(", ") : undefined,
      logoFile: typeof meta.icon === "string" ? meta.icon : undefined,
    };
  } catch {
    return null;
  }
}

/** Legacy Forge mcmod.info (array, or {modList: []}). */
export function parseMcmodInfo(text: string, jarFileName: string, manifestText?: string): ModMetadata | null {
  try {
    const parsed = JSON.parse(text.replace(/^\uFEFF/, ""));
    const list: any[] = Array.isArray(parsed) ? parsed : parsed?.modList ?? [];
    const mod = list.find((m) => m?.modid) ?? list[0];
    if (!mod?.modid) return null;
    return {
      modId: String(mod.modid),
      name: String(mod.name || mod.modid),
      version: resolveVersion(mod.version, manifestText, jarFileName),
      description: mod.description,
      authors: toAuthors(mod.authorList ?? mod.authors),
      homepage: mod.url,
      logoFile: mod.logoFile,
      credits: mod.credits,
    };
  } catch {
    return null;
  }
}
