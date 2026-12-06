/**
 * Single source of truth for the config file types MCED can discover and edit.
 * (Previously duplicated in ConfigService, four dialogs and the main process.)
 */
export type ParsedFormat = "toml" | "json" | "json5" | "yaml" | "cfg" | "properties";

const FORMAT_BY_EXTENSION: Record<string, ParsedFormat> = {
  ".toml": "toml",
  ".json": "json",
  ".jsonc": "json5", // JSON with comments
  ".json5": "json5",
  ".yaml": "yaml",
  ".yml": "yaml",
  ".cfg": "cfg",
  ".conf": "cfg", // HOCON / Forge-style
  ".properties": "properties",
  ".ini": "properties",
  ".txt": "properties",
};

/** Extensions (with leading dot) scanned by default. ".txt" is only parsed in the main config folder. */
export const CONFIG_EXTENSIONS: string[] = Object.keys(FORMAT_BY_EXTENSION).filter((e) => e !== ".txt");

/** Same list without the leading dot. */
export const CONFIG_EXTENSIONS_NO_DOT: string[] = CONFIG_EXTENSIONS.map((e) => e.slice(1));

export function formatForFile(fileName: string): ParsedFormat | undefined {
  const i = fileName.lastIndexOf(".");
  return i < 0 ? undefined : FORMAT_BY_EXTENSION[fileName.slice(i).toLowerCase()];
}
