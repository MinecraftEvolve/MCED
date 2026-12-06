import path from "path";
import os from "os";
import { realpathSync, existsSync } from "fs";

/**
 * Central security helpers for the main process.
 *
 * The renderer is treated as untrusted: every filesystem path it sends over IPC must
 * sit inside a "root" the user explicitly opened (via a native dialog or a successful
 * instance detection) or inside one of the app's own directories.
 */

const roots = new Set<string>();
const exactFiles = new Set<string>();

/** Allow one specific file (e.g. the generated changelog page in the temp dir). */
export function allowExactFile(p: string): void {
  exactFiles.add(norm(path.resolve(p)));
}

const IS_WIN = process.platform === "win32";
const norm = (p: string) => (IS_WIN ? p.toLowerCase() : p);

function realish(p: string): string {
  // Resolve symlinks of the deepest existing ancestor so symlinks can't escape a root.
  let current = path.resolve(p);
  const tail: string[] = [];
  while (!existsSync(current)) {
    const parent = path.dirname(current);
    if (parent === current) break;
    tail.unshift(path.basename(current));
    current = parent;
  }
  let real = current;
  try {
    real = realpathSync(current);
  } catch {
    /* keep unresolved */
  }
  return path.join(real, ...tail);
}

/** True for paths too broad to ever be a legitimate instance root (/, C:\, $HOME, ...). */
function isTooBroad(p: string): boolean {
  const resolved = path.resolve(p);
  if (path.parse(resolved).root === resolved) return true;
  if (norm(resolved) === norm(path.resolve(os.homedir()))) return true;
  return resolved.split(path.sep).filter(Boolean).length < 2;
}

export function registerRoot(p: unknown): boolean {
  if (typeof p !== "string" || !p || isTooBroad(p)) return false;
  roots.add(norm(realish(p)));
  return true;
}

export function isPathAllowed(p: unknown): boolean {
  if (typeof p !== "string" || !p || p.includes("\0")) return false;
  if (exactFiles.has(norm(path.resolve(p)))) return true;
  const target = norm(realish(p));
  for (const root of roots) {
    if (target === root || target.startsWith(root + path.sep)) return true;
  }
  return false;
}

export function assertPathAllowed(p: unknown): string {
  if (!isPathAllowed(p)) {
    throw new Error("Access denied: path is outside the opened instance");
  }
  return p as string;
}

/** Extensions the app may create, overwrite or delete (reads are not restricted by type). */
const WRITABLE_EXTENSIONS = new Set([
  ".toml", ".json", ".json5", ".jsonc", ".hjson", ".yaml", ".yml", ".properties", ".cfg",
  ".conf", ".ini", ".txt", ".xml", ".snbt", ".mcmeta", ".js", ".ts", ".zs", ".mcfunction",
  ".md", ".html", ".lang", ".log", ".csv", ".zip", ".bak",
]);

export function assertWritablePath(p: unknown): string {
  assertPathAllowed(p);
  const ext = path.extname(p as string).toLowerCase();
  if (!WRITABLE_EXTENSIONS.has(ext)) {
    throw new Error(`Refusing to modify files of type "${ext || "(none)"}"`);
  }
  return p as string;
}

/** Only web links (plus the generated changelog page) may be opened externally. */
export function isSafeExternalUrl(raw: unknown, tempDir?: string): boolean {
  if (typeof raw !== "string" || raw.length > 2048) return false;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.protocol === "https:" || url.protocol === "http:") return true;
  if (url.protocol === "file:" && tempDir) {
    try {
      const file = decodeURIComponent(url.pathname).replace(/^\/(?=[A-Za-z]:)/, "");
      const expected = path.join(tempDir, "mced-changelog.html");
      return norm(path.resolve(file)) === norm(path.resolve(expected));
    } catch {
      return false;
    }
  }
  return false;
}

/** Whitelist of Electron path names the renderer may query. */
export const ALLOWED_APP_PATHS = new Set(["temp", "userData", "documents", "downloads", "desktop", "home"]);

/**
 * Split a user-configured editor command into [binary, ...args] without a shell.
 * Rejects shell metacharacters so the value can never chain commands.
 */
export function parseEditorCommand(cmd: string): string[] {
  if (/[;&|<>`$\n\r\0]/.test(cmd)) throw new Error("Invalid characters in editor command");
  const parts = cmd.match(/"[^"]*"|'[^']*'|\S+/g)?.map((s) => s.replace(/^["']|["']$/g, ""));
  if (!parts || parts.length === 0) throw new Error("Empty editor command");
  return parts;
}
