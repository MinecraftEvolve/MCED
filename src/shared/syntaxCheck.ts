import TOML from "@iarna/toml";
import JSON5 from "json5";
import yaml from "js-yaml";

/**
 * Best-effort syntax validation used before saving raw edits.
 * Returns a human-readable error, or null when the content is fine / the type isn't checked.
 * Lenient formats (json5/jsonc/hjson, cfg, properties, ...) are not strictly checked.
 */
/** Vanilla player-list files: a strict JSON array of entries with a uuid and a name (or ip). */
const PLAYER_LIST = /(^|[\\/])(ops|whitelist|banned-players|banned-ips)\.json$/i;

function checkPlayerList(fileName: string, content: string): string | null {
  let data: unknown;
  try {
    data = JSON.parse(content);
  } catch (e) {
    return e instanceof Error ? e.message.split("\n")[0] : String(e);
  }
  if (!Array.isArray(data)) return "must be a JSON array";
  const ips = /banned-ips/i.test(fileName);
  for (let i = 0; i < data.length; i++) {
    const e = data[i] as Record<string, unknown> | null;
    if (!e || typeof e !== "object") return `entry ${i} is not an object`;
    if (ips ? typeof e.ip !== "string" : typeof e.uuid !== "string" || typeof e.name !== "string")
      return `entry ${i} needs ${ips ? '"ip"' : '"uuid" and "name"'}`;
    if (/ops\.json$/i.test(fileName) && e.level !== undefined && ![1, 2, 3, 4].includes(e.level as number))
      return `entry ${i}: "level" must be 1-4`;
  }
  return null;
}

export function checkSyntax(fileName: string, content: string): string | null {
  if (PLAYER_LIST.test(fileName)) return checkPlayerList(fileName, content);
  const dot = fileName.lastIndexOf(".");
  const ext = dot >= 0 ? fileName.slice(dot).toLowerCase() : "";
  try {
    switch (ext) {
      case ".toml":
        TOML.parse(content);
        break;
      case ".json":
        try {
          JSON.parse(content);
        } catch (e) {
          // Many mods accept comments / trailing commas in .json; only complain if JSON5 fails too.
          JSON5.parse(content);
        }
        break;
      case ".json5":
      case ".jsonc":
        JSON5.parse(content);
        break;
      case ".yaml":
      case ".yml":
        yaml.load(content);
        break;
      default:
        return null;
    }
  } catch (e) {
    return e instanceof Error ? e.message.split("\n")[0] : String(e);
  }
  return null;
}
