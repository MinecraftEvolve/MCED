/**
 * Single source of truth for the config file types MCED can discover and edit.
 * (Previously duplicated in ConfigService, four dialogs and the main process.)
 */
/** "raw" = discovered and editable in the text editor, but not parsed into form controls. */
export type ParsedFormat = "toml" | "json" | "json5" | "yaml" | "cfg" | "properties" | "snbt" | "raw";

const FORMAT_BY_EXTENSION: Record<string, ParsedFormat> = {
  ".toml": "toml",
  ".json": "json",
  ".jsonc": "json5", // JSON with comments
  ".json5": "json5",
  ".yaml": "yaml",
  ".yml": "yaml",
  ".cfg": "cfg",
  ".conf": "raw", // HOCON: the Forge .cfg writer would emit unquoted strings, so edit as text until there is a HOCON-aware writer
  ".properties": "properties",
  ".ini": "properties",
  ".txt": "properties",
  ".snbt": "snbt", // FTB Quests / Chunks / Essentials
  // Text formats shown in the raw editor only:
  ".xml": "raw",
  ".mcmeta": "raw",
  ".lang": "raw",
  ".mcfunction": "raw",
  ".zs": "raw", // CraftTweaker
  ".hjson": "raw",
};

/** Monaco language id for the raw editor. */
export function monacoLanguageFor(fileName: string): string {
  const ext = fileName.slice(fileName.lastIndexOf(".")).toLowerCase();
  switch (ext) {
    case ".json":
    case ".mcmeta":
      return "json";
    case ".jsonc":
    case ".json5":
    case ".hjson":
      return "jsonc";
    case ".yaml":
    case ".yml":
      return "yaml";
    case ".xml":
      return "xml";
    case ".toml":
    case ".ini":
    case ".conf":
    case ".cfg":
      return "ini";
    case ".js":
    case ".zs":
      return "javascript";
    default:
      return "plaintext";
  }
}

/** Extensions (with leading dot) scanned by default - kept in sync with the remote agent (see formatParity test). */
export const CONFIG_EXTENSIONS: string[] = Object.keys(FORMAT_BY_EXTENSION);

/** Same list without the leading dot. */
export const CONFIG_EXTENSIONS_NO_DOT: string[] = CONFIG_EXTENSIONS.map((e) => e.slice(1));

export function formatForFile(fileName: string): ParsedFormat | undefined {
  const i = fileName.lastIndexOf(".");
  return i < 0 ? undefined : FORMAT_BY_EXTENSION[fileName.slice(i).toLowerCase()];
}
