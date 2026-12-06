import { LoaderInfo } from "../../shared/types/instance.types";

/**
 * Pure helpers for detecting loader / Minecraft version from launcher metadata, version ids
 * and mod metadata. Kept free of fs/electron so they can be unit tested.
 */

export type LoaderType = LoaderInfo["type"];

export interface Detected {
  mc?: string;
  loader?: LoaderInfo;
}

const UNKNOWN = "Unknown";

/** Release (1.20.1), pre-release/RC and snapshot (24w14a) ids. */
const MC_VERSION_RE = /^(?:1\.\d+(?:\.\d+)?(?:-(?:pre|rc)\d+)?|\d{2}w\d{2}[a-z]|(?:2[5-9]|3\d)\.\d+(?:\.\d+)?)$/;

export function isMinecraftVersion(v: unknown): v is string {
  return typeof v === "string" && MC_VERSION_RE.test(v.trim());
}

/**
 * Map any loader-ish string ("NeoForge", "net.neoforged", "fabric-loader", "forge-47.2.0",
 * "org.quiltmc.quilt-loader", "LegacyFabric") to a loader type.
 * NeoForge MUST be checked before Forge because "neoforge" contains "forge".
 */
export function loaderFromName(name: unknown): Exclude<LoaderType, "vanilla"> | null {
  if (typeof name !== "string") return null;
  const n = name.toLowerCase();
  if (n.includes("neoforge")) return "neoforge";
  if (n.includes("quilt")) return "quilt";
  if (n.includes("fabric")) return "fabric";
  if (n.includes("forge")) return "forge";
  return null;
}

const clean = (v: unknown): string => (typeof v === "string" && v.trim() ? v.trim() : UNKNOWN);

function makeLoader(type: Exclude<LoaderType, "vanilla"> | null, version?: unknown): LoaderInfo | undefined {
  return type ? { type, version: clean(version) } : undefined;
}

/** NeoForge versions encode the MC version: 21.1.5 -> 1.21.1, 20.4.237 -> 1.20.4, 21.0.x -> 1.21. */
export function neoForgeToMinecraft(v: string): string | undefined {
  const m = v.match(/^(\d+)\.(\d+)(?:\.|$|-)/);
  if (!m) return undefined;
  const major = Number(m[1]);
  if (major < 19 || major > 30) return undefined;
  return m[2] === "0" ? `1.${major}` : `1.${major}.${m[2]}`;
}

/**
 * Parse a launcher "version id" such as
 *   1.20.1-forge-47.2.0, 1.12.2-forge1.12.2-14.23.5.2860, neoforge-21.1.5,
 *   fabric-loader-0.15.11-1.20.1, quilt-loader-0.26.0-1.20.1, 1.19.2
 */
export function parseVersionId(id: string): Detected {
  const s = id.trim();
  let m: RegExpMatchArray | null;

  if ((m = s.match(/^(?:fabric|quilt)-loader-([\d.]+(?:[-+][\w.]+)?)-(1\.\d+(?:\.\d+)?|\d{2}w\d{2}[a-z])$/i))) {
    return { mc: m[2], loader: makeLoader(s.toLowerCase().startsWith("quilt") ? "quilt" : "fabric", m[1]) };
  }
  if ((m = s.match(/^neoforge-(\d+\.\d+(?:\.\d+)?(?:-[\w.]+)?)$/i))) {
    return { mc: neoForgeToMinecraft(m[1]), loader: makeLoader("neoforge", m[1]) };
  }
  // 1.12.2-forge1.12.2-14.23.5.2860  /  1.20.1-forge-47.2.0
  if ((m = s.match(/^(1\.\d+(?:\.\d+)?)-forge-?(?:1\.\d+(?:\.\d+)?-)?([\d.]+)$/i))) {
    return { mc: m[1], loader: makeLoader("forge", m[2]) };
  }
  if ((m = s.match(/^forge-(?:(1\.\d+(?:\.\d+)?)-)?([\d.]+)$/i))) {
    return { mc: m[1], loader: makeLoader("forge", m[2]) };
  }
  if (isMinecraftVersion(s)) return { mc: s };
  return {};
}

/** CurseForge/Forge style loader id: "forge-47.2.0", "neoforge-21.1.5", "fabric-0.15.11", "quilt-0.26.0". */
export function parseLoaderId(id: unknown): LoaderInfo | undefined {
  if (typeof id !== "string") return undefined;
  const type = loaderFromName(id);
  if (!type) return undefined;
  const idx = id.indexOf("-");
  return makeLoader(type, idx >= 0 ? id.slice(idx + 1) : undefined);
}

// ── Launcher metadata ──────────────────────────────────────────────────────

/** MultiMC / Prism: mmc-pack.json */
export function parseMmcPack(json: any): Detected {
  const comps: any[] = Array.isArray(json?.components) ? json.components : [];
  const byUid = (uid: string) => comps.find((c) => c?.uid === uid);
  const mc = byUid("net.minecraft")?.version;
  // Order matters only for ambiguity; each uid is distinct.
  const loader =
    (byUid("net.neoforged") && makeLoader("neoforge", byUid("net.neoforged").version)) ||
    (byUid("org.quiltmc.quilt-loader") && makeLoader("quilt", byUid("org.quiltmc.quilt-loader").version)) ||
    (byUid("net.fabricmc.fabric-loader") && makeLoader("fabric", byUid("net.fabricmc.fabric-loader").version)) ||
    (byUid("net.minecraftforge") && makeLoader("forge", byUid("net.minecraftforge").version)) ||
    undefined;
  return { mc: isMinecraftVersion(mc) ? mc : undefined, loader };
}

/** CurseForge app: minecraftinstance.json */
export function parseCurseForgeInstance(json: any): Detected {
  const mc = json?.gameVersion ?? json?.baseModLoader?.minecraftVersion;
  const b = json?.baseModLoader;
  let loader: LoaderInfo | undefined;
  if (b) {
    const type = loaderFromName(b.name) ?? loaderFromName(b.forgeVersion ? "forge" : "");
    const version =
      b.forgeVersion || b.fabricVersion || b.neoForgeVersion || b.quiltVersion || parseLoaderId(b.name)?.version;
    loader = makeLoader(type, version);
  }
  return { mc: isMinecraftVersion(mc) ? mc : undefined, loader };
}

/** CurseForge modpack manifest.json */
export function parseCurseForgeManifest(json: any): Detected {
  const mc = json?.minecraft?.version;
  const loaders: any[] = Array.isArray(json?.minecraft?.modLoaders) ? json.minecraft.modLoaders : [];
  const primary = loaders.find((l) => l?.primary) ?? loaders[0];
  return { mc: isMinecraftVersion(mc) ? mc : undefined, loader: parseLoaderId(primary?.id) };
}

/** Modrinth modpack: modrinth.index.json */
export function parseModrinthIndex(json: any): Detected {
  const d = json?.dependencies ?? {};
  const mc = d.minecraft;
  let loader: LoaderInfo | undefined;
  if (d["neoforge"]) loader = makeLoader("neoforge", d["neoforge"]);
  else if (d["quilt-loader"]) loader = makeLoader("quilt", d["quilt-loader"]);
  else if (d["fabric-loader"]) loader = makeLoader("fabric", d["fabric-loader"]);
  else if (d["forge"]) loader = makeLoader("forge", d["forge"]);
  return { mc: isMinecraftVersion(mc) ? mc : undefined, loader };
}

/** Modrinth App profile (profile.json / DB row shape). */
export function parseModrinthProfile(json: any): Detected {
  const mc = json?.game_version ?? json?.metadata?.game_version;
  const l = json?.loader ?? json?.metadata?.loader;
  const lv = json?.loader_version ?? json?.metadata?.loader_version;
  return { mc: isMinecraftVersion(mc) ? mc : undefined, loader: makeLoader(loaderFromName(l), lv) };
}

/** ATLauncher: instance.json */
export function parseAtLauncher(json: any): Detected {
  const mc = json?.id ?? json?.minecraft ?? json?.launcher?.minecraft;
  const lv = json?.launcher?.loaderVersion;
  return {
    mc: isMinecraftVersion(mc) ? mc : undefined,
    loader: lv ? makeLoader(loaderFromName(lv.type), lv.version ?? lv.rawVersion) : undefined,
  };
}

/** GDLauncher (legacy flat and new nested `loader` object). */
export function parseGdLauncher(json: any): Detected {
  const l = json?.loader;
  if (l && typeof l === "object") {
    const mc = l.mcVersion ?? json.mcVersion;
    return {
      mc: isMinecraftVersion(mc) ? mc : undefined,
      loader: makeLoader(loaderFromName(l.loaderType ?? l.type), l.loaderVersion ?? l.version),
    };
  }
  const mc = json?.mcVersion ?? json?.gameVersion;
  return {
    mc: isMinecraftVersion(mc) ? mc : undefined,
    loader: makeLoader(loaderFromName(json?.loader ?? json?.modloader), json?.loaderVersion),
  };
}

/** FTB App / legacy FTB: instance or modpack json. */
export function parseFtb(json: any): Detected {
  const mc = json?.mcVersion ?? json?.gameVersion ?? json?.minecraftVersion;
  return {
    mc: isMinecraftVersion(mc) ? mc : undefined,
    loader: makeLoader(loaderFromName(json?.modLoader ?? json?.loader), json?.modLoaderVersion ?? json?.loaderVersion),
  };
}

// ── Mod metadata / file system hints ───────────────────────────────────────

/** Pull the first concrete Minecraft version out of a maven or semver range: "[1.20.1,1.21)" -> 1.20.1 */
export function minecraftFromRange(range: unknown): string | undefined {
  if (typeof range !== "string") return undefined;
  const m = range.match(/1\.\d{1,2}(?:\.\d{1,2})?/);
  return m && isMinecraftVersion(m[0]) ? m[0] : undefined;
}

/** Read the Minecraft dependency range from a (neo)forge mods.toml text without a full TOML parse. */
export function minecraftFromModsToml(text: string): string | undefined {
  // [[dependencies.xyz]] ... modId="minecraft" ... versionRange="[1.20.1,1.21)"
  const blocks = text.split(/\[\[\s*dependencies[^\]]*\]\]/).slice(1);
  for (const block of blocks) {
    const body = block.split(/\n\s*\[\[/)[0];
    if (/modId\s*=\s*["']minecraft["']/.test(body)) {
      const r = body.match(/versionRange\s*=\s*["']([^"']+)["']/);
      const v = minecraftFromRange(r?.[1]);
      if (v) return v;
    }
  }
  return undefined;
}

/** Guess mod type from jar entry names. Returns null when it isn't a mod. */
export function loaderFromJarEntries(names: Iterable<string>): LoaderType | null {
  let forgeToml = false;
  let fabric = false;
  let quilt = false;
  for (const n of names) {
    if (n === "META-INF/neoforge.mods.toml") return "neoforge";
    if (n === "META-INF/mods.toml") forgeToml = true;
    else if (n === "fabric.mod.json") fabric = true;
    else if (n === "quilt.mod.json") quilt = true;
    else if (n === "mcmod.info") forgeToml = true;
  }
  if (quilt) return "quilt";
  if (fabric) return "fabric";
  return forgeToml ? "forge" : null;
}

/** Majority vote helper: returns the most common key (ties resolved by first seen). */
export function vote<T>(items: T[]): T | undefined {
  const counts = new Map<T, number>();
  for (const i of items) counts.set(i, (counts.get(i) ?? 0) + 1);
  let best: T | undefined;
  let bestN = 0;
  for (const [k, n] of counts) {
    if (n > bestN) {
      best = k;
      bestN = n;
    }
  }
  return best;
}

/**
 * Loader from the libraries folder layout of a server pack or vanilla-launcher install.
 * `entries` are relative library paths such as "net/neoforged/neoforge/21.1.5".
 */
export function loaderFromLibraryPaths(paths: string[]): Detected {
  for (const p of paths) {
    let m: RegExpMatchArray | null;
    if ((m = p.match(/^net\/neoforged\/neoforge\/([^/]+)$/))) {
      return { mc: neoForgeToMinecraft(m[1]), loader: makeLoader("neoforge", m[1]) };
    }
  }
  for (const p of paths) {
    let m: RegExpMatchArray | null;
    if ((m = p.match(/^net\/minecraftforge\/forge\/(1\.\d+(?:\.\d+)?)-([\d.]+)$/))) {
      return { mc: m[1], loader: makeLoader("forge", m[2]) };
    }
    if ((m = p.match(/^org\/quiltmc\/quilt-loader\/([^/]+)$/))) {
      return { loader: makeLoader("quilt", m[1]) };
    }
    if ((m = p.match(/^net\/fabricmc\/fabric-loader\/([^/]+)$/))) {
      return { loader: makeLoader("fabric", m[1]) };
    }
  }
  return {};
}

/** Mod version from a jar file name when metadata only has a placeholder: "create-1.20.1-0.5.1.f.jar" -> 0.5.1.f */
export function versionFromFileName(fileName: string): string | undefined {
  const base = fileName.replace(/\.jar(\.disabled)?$/i, "");
  const m = base.match(/[-_+](?:(?:mc|forge|fabric|neoforge)[-_]?)?v?(\d+(?:\.\d+){1,3}[\w.+-]*)$/i);
  if (!m) return undefined;
  // "create-1.20.1-0.5.1.f": drop a leading Minecraft version segment
  let v = m[1];
  for (;;) {
    const next = v.replace(/^(?:1\.\d{1,2}(?:\.\d{1,2})?|mc|forge|fabric|neoforge|quilt)[-_+]/i, "");
    if (next === v) break;
    v = next;
  }
  return /^\d/.test(v) ? v : undefined;
}
