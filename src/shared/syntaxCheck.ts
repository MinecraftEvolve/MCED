import TOML from "@iarna/toml";
import JSON5 from "json5";
import yaml from "js-yaml";

/**
 * Best-effort syntax validation used before saving raw edits.
 * Returns a human-readable error, or null when the content is fine / the type isn't checked.
 * Lenient formats (json5/jsonc/hjson, cfg, properties, ...) are not strictly checked.
 */
export function checkSyntax(fileName: string, content: string): string | null {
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
