/**
 * Decide which mod a config file belongs to.
 *
 * Each (file, mod) pair gets a score; a file is owned by the best-scoring mod. This replaces a
 * boolean "does the name look similar" check that couldn't tell `create` from
 * `create_enchantment_industry` and missed names like `sodium-options.json`.
 */

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

/** Config folders shared by several mods: parent -> (subfolder -> modId) */
const SHARED_FOLDERS: Record<string, Record<string, string>> = {
  xaero: { minimap: "xaerominimap", "world-map": "xaeroworldmap", lib: "xaerominimap" },
};

const SUFFIX_WORDS = new Set([
  "client", "common", "server", "forge", "fabric", "neoforge", "quilt", "default", "defaults",
  "config", "configs", "options", "settings", "general", "main", "cfg", "toml", "world",
]);

export function stripExtension(fileName: string): string {
  return fileName.replace(/\.(toml|jsonc?|json5|hjson|ya?ml|properties|cfg|conf|ini|txt|snbt|xml|mcmeta|lang|zs|mcfunction)$/i, "");
}

/** 0 = no match; higher = stronger. */
export function scoreMatch(relativePath: string, modId: string): number {
  const id = norm(modId);
  if (id.length < 2) return 0;
  const parts = relativePath.split(/[\\/]/).filter(Boolean);
  if (parts.length === 0) return 0;
  const stemRaw = stripExtension(parts[parts.length - 1]);
  const folders = parts.slice(0, -1);

  for (let i = 0; i < folders.length - 1; i++) {
    const mapped = SHARED_FOLDERS[folders[i].toLowerCase()]?.[folders[i + 1].toLowerCase()];
    if (mapped && norm(mapped) === id) return 1000;
  }

  let best = 0;
  for (const folder of folders) {
    const f = norm(folder);
    if (f === id) best = Math.max(best, 900 + id.length);
    // "betterdeserttemples/forge-1_20/config.toml": strip loader/version decoration
    const bare = f.replace(/(?:forge|fabric|neoforge|quilt)?\d+(?:\d+)*/g, "");
    if (bare && bare === id) best = Math.max(best, 880 + id.length);
  }
  if (best) return best;

  const stem = norm(stemRaw);
  if (stem === id) return 800 + id.length;

  // Token prefix: "create_enchantment_industry-common" -> tokens [create, enchantment, industry, common]
  const tokens = stemRaw.split(/[-_.\s]+/).filter(Boolean).map(norm).filter(Boolean);
  let acc = "";
  for (let k = 0; k < tokens.length; k++) {
    acc += tokens[k];
    if (acc === id) {
      const rest = tokens.slice(k + 1);
      // "create-common" is a strong match; "create-something-unrelated" is weaker but still ours
      const known = rest.every((t) => SUFFIX_WORDS.has(t));
      return (known ? 700 : 600) + id.length - rest.length;
    }
    if (acc.length > id.length) break;
  }

  // No separator: "createcommon"
  if (stem.startsWith(id)) {
    const rest = stem.slice(id.length);
    if (SUFFIX_WORDS.has(rest)) return 500 + id.length;
  }
  return 0;
}

/** The mod that owns this file, or null when nothing matches. */
export function bestOwner(relativePath: string, modIds: string[]): string | null {
  let best: string | null = null;
  let bestScore = 0;
  for (const id of modIds) {
    const sc = scoreMatch(relativePath, id);
    if (sc > bestScore) {
      best = id;
      bestScore = sc;
    }
  }
  return best;
}
