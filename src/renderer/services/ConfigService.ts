import { CONFIG_EXTENSIONS,formatForFile } from "../../shared/configFormats";
import { ConfigFile,ConfigSetting,UserComment } from "../types/config.types";
import { TomlParser } from "./parsers/TomlParser";
import { SnbtParser } from "./parsers/SnbtParser";
import JSON5 from "json5";
import { parseCfg,setCfgValue } from "./formats/cfg";
import { parseProperties,setPropertiesValue } from "./formats/properties";
import { parseYamlSettings,setYamlValue } from "./formats/yaml";
import { setJsonValue } from "./formats/json";
import { setTomlValue } from "./formats/toml";
import { sameValue } from "./formats/common";
import { readUserComments, writeUserComments, supportsInlineNotes, readSidecarNotes, writeSidecarNotes, type InlineFormat } from "./formats/userComments";
import { notifyWarning } from "../utils/notify";
import { bestOwner } from "./configMatching";
import { HintMap,normalizeKey } from "../../shared/langHints";

/** The default config a mod ships inside its jar for a given config file (exact path first, then by file name). */
export function findBundled<T extends { relativePath: string }>(bundled: T[], configName: string): T | undefined {
  const rel = configName.replace(/\\/g, "/").toLowerCase();
  const base = rel.split("/").pop();
  return (
    bundled.find((b) => b.relativePath.toLowerCase() === rel) ??
    bundled.find((b) => b.relativePath.toLowerCase().split("/").pop() === base)
  );
}

export class ConfigService {
  private tomlParser = new TomlParser();
  private snbtParser = new SnbtParser();
  /**
   * Well-known files that live in the instance/server root instead of config/.
   * Shown under the synthetic "Server Files" entry.
   */
  static readonly SERVER_FILES = [
    "server.properties",
    "bukkit.yml",
    "spigot.yml",
    "paper.yml",
    "user_jvm_args.txt",
    "jvm.args",
    "ops.json",
    "whitelist.json",
    "banned-players.json",
    "banned-ips.json",
  ];

  async loadServerFiles(instancePath: string): Promise<ConfigFile[]> {
    const configs: ConfigFile[] = [];
    for (const name of ConfigService.SERVER_FILES) {
      try {
        const filePath = `${instancePath}/${name}`;
        if (!(await window.api.fileExists(filePath))) continue;
        const res = await window.api.readFile(filePath);
        if (!res.success || typeof res.content !== "string") continue;
        const config = await this.parseConfig(name, res.content, filePath, "server");
        if (config) configs.push(config);
      } catch {
        /* skip unreadable file */
      }
    }
    return configs;
  }

  /**
   * Fill in labels and (missing) descriptions from the mod's own language file.
   * A setting's own comment from the config file always wins over the jar tooltip.
   */
  applyHints(configs: ConfigFile[], hints: HintMap): ConfigFile[] {
    if (!hints || Object.keys(hints).length === 0) return configs;
    for (const cfg of configs) {
      for (const setting of cfg.settings) {
        const last = setting.key.split(/[./]/).pop() ?? setting.key;
        const hint = hints[normalizeKey(last)];
        if (!hint) continue;
        // ignore labels that are just the key again
        if (hint.label && normalizeKey(hint.label) !== normalizeKey(last)) setting.label = hint.label;
        if (hint.tooltip && !setting.description && !setting.comment) setting.description = hint.tooltip;
      }
    }
    return configs;
  }

  /**
   * Apply everything a mod jar knows about its settings: labels/tooltips, bundled default values
   * and annotation-declared ranges. Anything the config file itself states (comments, ranges) wins.
   */
  async applyJarInfo(
    configs: ConfigFile[],
    info: {
      hints?: HintMap;
      bundled?: { relativePath: string; content: string }[];
      fields?: Record<string, { min?: number; max?: number; comment?: string }>;
    }
  ): Promise<ConfigFile[]> {
    this.applyHints(configs, info.hints ?? {});

    const bundled = info.bundled ?? [];
    for (const cfg of configs) {
      const match = findBundled(bundled, cfg.name);
      if (match) {
        try {
          const defaults = new Map(
            (await this.parseSettingsCore(match.content, cfg.format)).map((d) => [d.key, d.value] as const)
          );
          for (const st of cfg.settings) {
            const d = defaults.get(st.key);
            // only when the file itself didn't declare a default (parsers fall back to the current value)
            if (d !== undefined && sameValue(st.defaultValue, st.value)) st.defaultValue = d as ConfigSetting["value"];
          }
        } catch {
          /* bundled file unparsable: skip */
        }
      }
    }

    const fields = info.fields ?? {};
    if (Object.keys(fields).length > 0) {
      for (const cfg of configs) {
        for (const st of cfg.settings) {
          if (st.range || (st.type !== "integer" && st.type !== "float" && st.type !== "number")) continue;
          const f = fields[normalizeKey(st.key.split(/[./]/).pop() ?? st.key)];
          if (!f) continue;
          if (f.min !== undefined && f.max !== undefined && f.min < f.max) {
            st.min = f.min;
            st.max = f.max;
            st.range = [f.min, f.max];
            st.type = "range";
          }
          if (f.comment && !st.description && !st.comment) st.description = f.comment;
        }
      }
    }
    return configs;
  }

  /**
   * Scan config/, defaultconfigs/ and serverconfig/ ONCE and assign every file to its best-matching mod.
   * Files nobody claims are returned in `other`. Earlier sources win on identical relative paths
   * (config > defaultconfigs > serverconfig).
   */
  async loadInstanceConfigs(
    instancePath: string,
    modIds: string[],
    folders: { configFolder?: string; defaultConfigsFolder?: string; serverConfigFolder?: string } = {}
  ): Promise<{ byMod: Map<string, ConfigFile[]>; other: ConfigFile[] }> {
    const byMod = new Map<string, ConfigFile[]>();
    const other: ConfigFile[] = [];
    const sources: { dir: string; kind: "client" | "server" | "server-default" }[] = [
      { dir: folders.configFolder || `${instancePath}/config`, kind: "client" },
    ];
    if (folders.defaultConfigsFolder) sources.push({ dir: folders.defaultConfigsFolder, kind: "server-default" });
    if (folders.serverConfigFolder) sources.push({ dir: folders.serverConfigFolder, kind: "server" });

    const seen = new Set<string>();
    for (const { dir, kind } of sources) {
      let listing;
      try {
        listing = await window.api.readdirRecursive(dir, { extensions: CONFIG_EXTENSIONS });
      } catch {
        continue;
      }
      if (!listing?.success || !listing.files) continue;
      for (const file of listing.files) {
        const key = file.relativePath.replace(/\\/g, "/").toLowerCase();
        if (seen.has(key)) continue;
        try {
          const res = await window.api.readFile(file.path);
          if (!res.success || typeof res.content !== "string") continue;
          const config = await this.parseConfig(file.relativePath, res.content, file.path, kind);
          if (!config) continue;
          seen.add(key);
          const owner = bestOwner(file.relativePath, modIds);
          if (owner) {
            const list = byMod.get(owner) ?? [];
            list.push(config);
            byMod.set(owner, list);
          } else {
            other.push(config);
          }
        } catch {
          /* unreadable file */
        }
      }
    }
    return { byMod, other };
  }

  /**
   * Config files for one mod. Pass `allModIds` so files of similarly named mods
   * (create vs create_enchantment_industry) are not stolen.
   */
  async loadModConfigs(
    instancePath: string,
    modId: string,
    defaultConfigsFolder?: string,
    serverConfigFolder?: string,
    allModIds?: string[],
    configFolder?: string
  ): Promise<ConfigFile[]> {
    try {
      const ids = allModIds && allModIds.includes(modId) ? allModIds : [...(allModIds ?? []), modId];
      const { byMod } = await this.loadInstanceConfigs(instancePath, ids, {
        configFolder,
        defaultConfigsFolder,
        serverConfigFolder,
      });
      return byMod.get(modId) ?? [];
    } catch {
      return [];
    }
  }

  /**
   * Parse config file content
   */
  private async parseConfig(
    fileName: string,
    content: string,
    filePath: string,
    configType: "client" | "server" | "server-default" = "client"
  ): Promise<ConfigFile | null> {
    const format = this.detectFormat(fileName);

    try {
      const settings = await this.parseSettings(content, format, fileName, filePath);

      return {
        name: fileName,
        filename: fileName,
        path: filePath,
        format,
        content, // ConfigContent type
        rawContent: content, // Store raw string content
        settings,
        configType,
      };
    } catch (error) {
      console.error(`[ConfigService] Error parsing ${fileName}:`, error);
      return null;
    }
  }

  /**
   * Detect config file format
   */
  private detectFormat(fileName: string): ConfigFile["format"] {
    // JVM argument files are plain text, not key=value pairs.
    if (/^(user_jvm_args\.txt|jvm\.args|ops\.json|whitelist\.json|banned-(players|ips)\.json|usercache\.json)$/i.test(fileName.split("/").pop() || "")) return "raw";
    return formatForFile(fileName) ?? "toml";
  }

  /**
   * Parse settings from config content
   */
  private async parseSettings(
    content: string,
    format: ConfigFile["format"],
    fileName = "",
    filePath = ""
  ): Promise<ConfigSetting[]> {
    const settings = await this.parseSettingsCore(content, format);
    return this.withUserComments(settings, content, format, fileName, filePath);
  }

  private async parseSettingsCore(content: string, format: ConfigFile["format"]): Promise<ConfigSetting[]> {
    const settings: ConfigSetting[] = [];

    if (format === "toml") {
      return this.parseToml(content);
    } else if (format === "json5") {
      return this.parseJson5(content);
    } else if (format === "json") {
      return this.parseJson(content);
    } else if (format === "properties") {
      return parseProperties(content);
    } else if (format === "cfg") {
      return parseCfg(content);
    } else if (format === "yaml") {
      return parseYamlSettings(content);
    } else if (format === "snbt") {
      return this.snbtParser.parse(content);
    }

    // "raw" formats (xml, mcmeta, zs, ...) have no form controls; they open in the text editor.
    return settings;
  }

  /** Attach user notes (`@MCED:` lines in the file, or the sidecar store for comment-less formats). */
  private withUserComments(
    settings: ConfigSetting[],
    content: string,
    format: ConfigFile["format"],
    fileName: string,
    filePath: string
  ): ConfigSetting[] {
    const notes = supportsInlineNotes(format, fileName)
      ? readUserComments(content, format)
      : filePath
        ? readSidecarNotes(filePath)
        : new Map();
    for (const s of settings) {
      const found = notes.get(s.key);
      if (found) s.userComments = found;
    }
    return settings;
  }

  /**
   * Parse TOML config with full metadata extraction
   */
  private parseToml(content: string): ConfigSetting[] {
    const settings: ConfigSetting[] = [];

    try {
      // Use enhanced parser to get metadata
      const { data, metadata } = this.tomlParser.parseWithMetadata(content);

      // Flatten the TOML object into settings
      this.extractSettingsFromToml(data, settings, "", metadata);
    } catch (error) {
      // Fallback to simple parsing
      return this.parseTomlFallback(content);
    }

    return settings;
  }

  /**
   * Recursively extract settings from TOML data
   */
  private extractSettingsFromToml(
    obj: any,
    settings: ConfigSetting[],
    path: string,
    metadata: Map<string, any>
  ) {
    for (const [key, value] of Object.entries(obj)) {
      const fullKey = path ? `${path}.${key}` : key;

      if (typeof value === "object" && value !== null && !Array.isArray(value)) {
        // Nested object - recurse
        this.extractSettingsFromToml(value, settings, fullKey, metadata);
      } else {
        // Leaf value - create setting with metadata
        const meta = metadata.get(fullKey) || metadata.get(key) || {};

        const setting: ConfigSetting = {
          key: fullKey,
          value,
          defaultValue: meta.defaultValue !== undefined ? meta.defaultValue : value,
          type:
            meta.allowedValues && meta.allowedValues.length > 0
              ? "enum"
              : this.inferType(value, meta),
          description: meta.description,
          section: path || undefined,
          range: meta.range,
          min: meta.range ? meta.range[0] : undefined,
          max: meta.range ? meta.range[1] : undefined,
          options: meta.allowedValues,
          enumValues: meta.allowedValues,
          unit: meta.unit,
        };

        settings.push(setting);
      }
    }
  }

  /**
   * Fallback TOML parser (simple line-by-line)
   */
  private parseTomlFallback(content: string): ConfigSetting[] {
    const settings: ConfigSetting[] = [];
    const lines = content.split("\n");
    let currentSection = "";
    let currentComments: string[] = [];
    let userComments: UserComment[] = [];

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();

      // Section header
      if (line.startsWith("[") && line.endsWith("]")) {
        currentSection = line.slice(1, -1);
        currentComments = [];
        userComments = [];
        continue;
      }

      // MCED user comment
      if (line.startsWith("#@MCED:")) {
        const commentContent = line.substring(7).trim(); // Remove "#@MCED:"
        const pipeIndex = commentContent.indexOf("|");

        if (pipeIndex !== -1) {
          const timestamp = commentContent.substring(0, pipeIndex).trim();
          const text = commentContent.substring(pipeIndex + 1).trim();

          userComments.push({
            id: `${timestamp}-${Math.random().toString(36).substr(2, 9)}`,
            timestamp,
            text,
          });
        }
        continue;
      }

      // Regular comment
      if (line.startsWith("#")) {
        const comment = line.slice(1).trim();
        if (comment && comment !== ".") {
          currentComments.push(comment);
        }
        continue;
      }

      // Key-value pair
      if (line.includes("=")) {
        const [key, ...valueParts] = line.split("=");
        const value = valueParts.join("=").trim();

        const fullKey = currentSection ? `${currentSection}.${key.trim()}` : key.trim();
        const description = currentComments.join(" ");

        // Create metadata object for type detection
        const metadata = description ? { description } : undefined;

        const setting: ConfigSetting = {
          key: fullKey,
          value: this.parseValue(value),
          defaultValue: this.parseValue(value),
          type: this.inferType(this.parseValue(value), metadata),
          description: description || undefined,
          section: currentSection || undefined,
          userComments: userComments.length > 0 ? [...userComments] : undefined,
        };

        settings.push(setting);
        currentComments = [];
        userComments = [];
      } else if (line !== "") {
        // Reset comments on non-empty non-setting lines
        currentComments = [];
        userComments = [];
      }
    }

    return settings;
  }

  /**
   * Parse JSON config
   */
  private parseJson5(content: string): ConfigSetting[] {
    const settings: ConfigSetting[] = [];

    try {
      // First, extract comments from the JSON5 content
      const commentMap = this.extractJsonComments(content);

      const obj = JSON5.parse(content);
      this.extractSettings(obj, settings, "", commentMap);
    } catch (error) {
      console.error("[ConfigService] Failed to parse JSON5:", error);
      // Silently fail
    }

    return settings;
  }

  private parseJson(content: string): ConfigSetting[] {
    const settings: ConfigSetting[] = [];

    try {
      // Try to extract comments from plain JSON (though standard JSON doesn't support them)
      const commentMap = this.extractJsonComments(content);

      let obj: any;
      try {
        obj = JSON.parse(content);
      } catch {
        // Many mod configs are "JSON with comments" or have trailing commas - JSON5 handles both.
        obj = JSON5.parse(content);
      }
      this.extractSettings(obj, settings, "", commentMap);
    } catch (error) {
      // Silently fail
    }

    return settings;
  }

  /**
   * Extract comments from JSON/JSON5 content
   */
  private extractJsonComments(content: string): Map<string, string> {
    const commentMap = new Map<string, string>();
    const lines = content.split("\n");
    let lastComment = "";

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();

      // Single-line comment
      if (line.startsWith("//")) {
        if (/^\/\/\s*@MCED:/.test(line)) continue; // our own user comment, not a description
        const comment = line.substring(2).trim();
        lastComment = lastComment ? `${lastComment} ${comment}` : comment;
        continue;
      }

      // Multi-line comment start
      if (line.includes("/*")) {
        const commentText = line.substring(line.indexOf("/*") + 2);

        // Check if comment ends on same line
        if (commentText.includes("*/")) {
          const endIndex = commentText.indexOf("*/");
          lastComment = commentText.substring(0, endIndex).trim();
          continue;
        }

        // Multi-line comment - collect until */
        const commentLines = [commentText];
        for (let j = i + 1; j < lines.length; j++) {
          i = j;
          const nextLine = lines[j];
          if (nextLine.includes("*/")) {
            commentLines.push(nextLine.substring(0, nextLine.indexOf("*/")).trim());
            break;
          }
          commentLines.push(nextLine.trim());
        }
        lastComment = commentLines.join(" ").replace(/\*/g, "").trim();
        continue;
      }

      // Property line - associate comment with this property
      if (line.includes(":") && !line.startsWith("{") && !line.startsWith("[")) {
        const colonIndex = line.indexOf(":");
        let propertyName = line.substring(0, colonIndex).trim();

        // Remove quotes from property name
        propertyName = propertyName.replace(/["']/g, "");

        if (lastComment && propertyName) {
          commentMap.set(propertyName, lastComment);
        }
        lastComment = "";
      }
    }

    return commentMap;
  }

  /**
   * Recursively extract settings from object
   */
  private extractSettings(
    obj: any,
    settings: ConfigSetting[],
    path: string,
    commentMap?: Map<string, string>
  ) {
    for (const [key, value] of Object.entries(obj)) {
      const fullKey = path ? `${path}.${key}` : key;

      if (typeof value === "object" && value !== null && !Array.isArray(value)) {
        // Nested object - recurse
        this.extractSettings(value, settings, fullKey, commentMap);
      } else {
        // Leaf value - create setting with comment if available
        const comment = commentMap?.get(key) || "";
        settings.push(this.createSetting(fullKey, value, comment, path));
      }
    }
  }

  /**
   * Parse value string to appropriate type
   */
  private parseValue(value: string): any {
    // Remove quotes
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      return value.slice(1, -1);
    }

    // Boolean
    if (value === "true") return true;
    if (value === "false") return false;

    // Number
    if (!isNaN(Number(value))) {
      return Number(value);
    }

    // Array
    if (value.startsWith("[") && value.endsWith("]")) {
      try {
        return JSON.parse(value);
      } catch {
        return value;
      }
    }

    return value;
  }

  /**
   * Create a config setting object
   */
  private createSetting(key: string, value: any, comment: string, section: string): ConfigSetting {
    // Create metadata from comment for better type detection
    const metadata = comment ? { description: comment } : undefined;

    return {
      key,
      value,
      defaultValue: value,
      type: this.inferType(value, metadata),
      description: comment || undefined,
      section: section || undefined,
    };
  }

  /**
   * Infer setting type from value and metadata
   */
  private inferType(value: any, metadata?: any): ConfigSetting["type"] {
    // Check for enum based on metadata
    if (
      metadata?.allowedValues &&
      Array.isArray(metadata.allowedValues) &&
      metadata.allowedValues.length > 0
    ) {
      return "enum";
    }

    // Check value type
    if (typeof value === "boolean") return "boolean";

    if (typeof value === "number") {
      // Check for range if metadata exists
      if (metadata?.range && Array.isArray(metadata.range)) {
        return "range";
      }
      return Number.isInteger(value) ? "integer" : "float";
    }

    if (Array.isArray(value)) {
      // Check if it's a list of specific values
      if (value.length > 0) {
        // All booleans?
        if (value.every((v) => typeof v === "boolean")) return "array";
        // All numbers?
        if (value.every((v) => typeof v === "number")) return "array";
        // All strings?
        if (value.every((v) => typeof v === "string")) return "array";
      }
      return "array";
    }

    // String could be enum if it matches common patterns
    if (typeof value === "string") {
      // Check for boolean strings (TRUE, FALSE, true, false)
      const upperValue = value.toUpperCase();
      if (upperValue === "TRUE" || upperValue === "FALSE") {
        return "boolean";
      }
      // Common enum patterns: UPPERCASE_WITH_UNDERSCORES
      if (/^[A-Z][A-Z0-9_]*$/.test(value)) {
        return "enum"; // Likely enum
      }
      // If metadata has description mentioning "Allowed Values" or similar
      if (
        metadata?.description &&
        (/allowed\s*values?/i.test(metadata.description) ||
          /valid\s*options?/i.test(metadata.description))
      ) {
        return "enum";
      }
    }

    return "string";
  }

  /**
   * Save config file
   */
  async saveConfig(config: ConfigFile): Promise<boolean> {
    try {
      const { content, failed } = await this.updateConfigContent(config);
      if (failed.length > 0) {
        notifyWarning(
          "Some settings were not saved",
          `${failed.length} setting(s) in ${config.name} couldn't be written safely (${failed
            .slice(0, 3)
            .join(", ")}${failed.length > 3 ? ", ..." : ""}). Use the raw editor for those.`,
          8000
        );
      }

      await this.backupOnce(config.path);
      const result = await window.api.writeFile(config.path, content);
      return result.success;
    } catch (error) {
      return false;
    }
  }

  /** Files already backed up in this session (we keep the pre-session version as `<file>.bak`). */
  private backedUp = new Set<string>();

  private async backupOnce(filePath: string): Promise<void> {
    if (this.backedUp.has(filePath) || filePath.endsWith(".bak")) return;
    this.backedUp.add(filePath);
    try {
      const current = await window.api.readFile(filePath);
      if (current.success && typeof current.content === "string") {
        await window.api.writeFile(`${filePath}.bak`, current.content);
      }
    } catch {
      /* a failed backup must never block saving */
    }
  }

  /** Make an edited value match the type of the original ("20" typed into a number field stays a number). */
  private coerceLike(original: unknown, next: unknown): unknown {
    if (typeof original === "number" && typeof next === "string" && next.trim() !== "" && Number.isFinite(Number(next))) {
      return Number(next);
    }
    if (typeof original === "boolean" && typeof next === "string" && /^(true|false)$/i.test(next)) {
      return next.toLowerCase() === "true";
    }
    return next;
  }

  /** Dispatch a single-value edit to the right per-format editor. null = couldn't be done safely. */
  private writeValue(format: ConfigFile["format"], content: string, key: string, value: unknown): string | null {
    switch (format) {
      case "toml": return setTomlValue(content, key, value);
      case "json":
      case "json5": return setJsonValue(content, key, value);
      case "yaml": return setYamlValue(content, key, value);
      case "cfg": return setCfgValue(content, key, value);
      case "properties": return setPropertiesValue(content, key, value);
      default: return null;
    }
  }

  /**
   * Update config content while preserving comments and adding user comments
   */
  private async updateConfigContent(config: ConfigFile): Promise<{ content: string; failed: string[] }> {
    let content = config.rawContent || config.content;
    const failed: string[] = [];

    if (config.format === "snbt") {
      return { content: this.snbtParser.update(content, config.settings), failed };
    }
    if (config.format === "raw") return { content, failed };

    // Work out what actually changed by re-parsing the file as it is on disk, then patch just
    // those values in place (comments, ordering and formatting are left alone).
    const originals = new Map(
      (await this.parseSettings(content, config.format, config.name, config.path)).map((s) => [s.key, s] as const)
    );
    const inline = supportsInlineNotes(config.format, config.name);
    const sidecar: Record<string, UserComment[]> = {};

    // For each setting, update its value and comments
    for (const setting of config.settings) {
      const original = originals.get(setting.key);
      if (original) {
        const next = this.coerceLike(original.value, setting.value);
        if (!sameValue(original.value, next)) {
          const updated = this.writeValue(config.format, content, setting.key, next);
          if (updated === null) failed.push(setting.key);
          else content = updated;
        }
      }

      // User notes: inline `@MCED:` lines where the format has comments, otherwise the sidecar store
      if (inline) {
        const had = (original?.userComments?.length ?? 0) > 0;
        const has = (setting.userComments?.length ?? 0) > 0;
        if (had || has) {
          const updated = writeUserComments(content, config.format as InlineFormat, setting.key, setting.userComments ?? []);
          if (updated !== null) content = updated;
          else if (has) failed.push(`${setting.key} (note)`);
        }
      } else if (setting.userComments) {
        sidecar[setting.key] = setting.userComments;
      }
    }
    if (!inline) writeSidecarNotes(config.path, sidecar);

    return { content, failed };
  }

  /**
   * Format value for config file
   */
  private formatValue(value: any): string {
    if (typeof value === "string") {
      return `"${value}"`;
    }
    if (Array.isArray(value)) {
      return JSON.stringify(value);
    }
    return String(value);
  }

  /**
   * Escape regex special characters
   */
  private escapeRegex(str: string): string {
    return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  /**
   * Match configs to mod
   */
  matchConfigsToMod(configs: ConfigFile[], modId: string): ConfigFile[] {
    return configs.filter((config) => {
      const fileName = config.name.toLowerCase();
      const modIdLower = modId.toLowerCase();

      // Exact prefix match (filename starts with modId or modId_)
      if (fileName === modIdLower) return true;
      if (fileName.startsWith(modIdLower + "-") || fileName.startsWith(modIdLower + "_")) return true;
      if (fileName.startsWith(modIdLower + ".")) return true;

      return false;
    });
  }

  /**
   * Migrate server configs to default configs
   * Copies all server config files from serverconfig folder to defaultconfigs folder
   */
  async migrateServerToDefaultConfigs(
    serverConfigFolder: string,
    defaultConfigsFolder: string
  ): Promise<{ success: boolean; message: string; movedCount: number }> {
    try {
      // Ensure defaultconfigs folder exists
      const defaultFolderResult = await window.api.readdir(defaultConfigsFolder);
      if (!defaultFolderResult.success) {
        return {
          success: false,
          message: "Default configs folder does not exist",
          movedCount: 0,
        };
      }

      // Get all files from serverconfig folder
      const serverResult = await window.api.readdir(serverConfigFolder);
      if (!serverResult.success || !serverResult.files) {
        return {
          success: false,
          message: "Could not read server config folder",
          movedCount: 0,
        };
      }

      // Filter for config files
      const configFiles = serverResult.files.filter(
        (file: string) =>
          formatForFile(file) !== undefined
      );

      let movedCount = 0;
      const errors: string[] = [];

      for (const fileName of configFiles) {
        try {
          // Read from serverconfig
          const sourceFile = `${serverConfigFolder}/${fileName}`;
          const readResult = await window.api.readFile(sourceFile);

          if (!readResult.success || !readResult.content) {
            errors.push(`Failed to read ${fileName}`);
            continue;
          }

          // Write to defaultconfigs (will overwrite if exists)
          const destFile = `${defaultConfigsFolder}/${fileName}`;
          const writeResult = await window.api.writeFile(destFile, readResult.content);

          if (!writeResult.success) {
            errors.push(`Failed to write ${fileName} to defaultconfigs`);
            continue;
          }

          // Delete from serverconfig after successful copy
          const deleteResult = await window.api.deleteFile(sourceFile);
          if (deleteResult.success) {
            movedCount++;
          } else {
            errors.push(`Copied ${fileName} but failed to delete from serverconfig`);
          }
        } catch (error) {
          errors.push(`Error processing ${fileName}: ${error}`);
        }
      }

      if (errors.length > 0) {
        return {
          success: false,
          message: `Moved ${movedCount} files with errors: ${errors.join(", ")}`,
          movedCount,
        };
      }

      return {
        success: true,
        message: `Successfully moved ${movedCount} config files to defaultconfigs`,
        movedCount,
      };
    } catch (error) {
      return {
        success: false,
        message: `Migration failed: ${error}`,
        movedCount: 0,
      };
    }
  }
}

export const configService = new ConfigService();
