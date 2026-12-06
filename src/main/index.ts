import { app, BrowserWindow, ipcMain, dialog, shell, safeStorage } from "electron";
import path from "path";
import { promises as fs } from "fs";
import { createHash } from "crypto";
import { execFile } from "child_process";
import {
  registerRoot, assertPathAllowed, assertWritablePath, isSafeExternalUrl, parseEditorCommand,
  allowExactFile, ALLOWED_APP_PATHS,
} from "./security";
import { JarScanner } from "./jar-scanner";
import { InstanceDetector } from "./instance-detector";
import { discordRPC } from "./DiscordRPC";
import { updateChecker } from "./UpdateChecker";
import { KubeJSService } from "./services/KubeJSService";
import { ItemRegistryService } from "./services/ItemRegistryService";
import { FluidRegistryService } from "./services/FluidRegistryService";
import { RecipeService } from "./services/RecipeService";
import { JarLoaderService } from "./services/JarLoaderService";
import { LaunchService } from './LaunchService';
import { RemoteConfigService } from "./services/RemoteConfigService";
import { RemoteConnection } from "../shared/types/remote.types";
import { registerContentHandlers } from "./ipc/content";
import { registerRemoteHandlers } from "./ipc/remote";
import "../shared/config"; // Import to silence console.logs in production

const execFileAsync = (file: string, args: string[]) =>
  new Promise<void>((resolve, reject) =>
    execFile(file, args, { windowsHide: true, timeout: 15000 }, (err) => (err ? reject(err) : resolve()))
  );

// The only file outside an opened instance the renderer may write: the generated changelog page.
allowExactFile(path.join(app.getPath("temp"), "mced-changelog.html"));

// Channels whose first argument is an instance folder (or a path inside one). Every call is
// checked against the folders the user actually opened, so a compromised renderer can't point
// the KubeJS / registry / recipe / launch services at arbitrary directories.
const INSTANCE_PATH_CHANNELS = [
  /^kubejs:(?!validateScript$)/,
  /^itemRegistry:/,
  /^fluidRegistry:/,
  /^recipe:/,
  /^game:(launch|kill|isRunning)$/,
  /^export:/,
  /^instance:migrateAllServerConfigs$/,
  /^detect-launcher$/,
  /^get-server-config-folder$/,
];
const rawIpcHandle = ipcMain.handle.bind(ipcMain);
ipcMain.handle = ((channel: string, listener: (event: any, ...args: any[]) => any) => {
  if (!INSTANCE_PATH_CHANNELS.some((re) => re.test(channel))) return rawIpcHandle(channel, listener);
  return rawIpcHandle(channel, (event: any, ...args: any[]) => {
    assertPathAllowed(args[0]);
    return listener(event, ...args);
  });
}) as typeof ipcMain.handle;

let mainWindow: BrowserWindow | null = null;

const isDev = process.env.NODE_ENV === "development" || !app.isPackaged;

const createWindow = () => {
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 1000,
    minHeight: 700,
    title: "Minecraft Config Editor",
    icon: path.join(__dirname, "../../assets/icon.png"),
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
    },
    backgroundColor: "#1a1a1a",
    show: false,
  });

  // Never let the renderer open new windows or navigate away from the app.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isSafeExternalUrl(url)) shell.openExternal(url);
    return { action: "deny" };
  });
  mainWindow.webContents.on("will-navigate", (event, url) => {
    const allowed = isDev ? url.startsWith("http://localhost:5173") : url.startsWith("file://");
    if (!allowed) {
      event.preventDefault();
      if (isSafeExternalUrl(url)) shell.openExternal(url);
    }
  });

  // Remove the menu bar completely
  mainWindow.setMenu(null);

  if (isDev) {
    mainWindow.loadURL("http://localhost:5173");
    mainWindow.webContents.openDevTools();
  } else {
    mainWindow.loadFile(path.join(__dirname, "../renderer/index.html"));
  }

  mainWindow.once("ready-to-show", () => {
    mainWindow?.show();
  });

  mainWindow.on("closed", () => {
    mainWindow = null;
    discordRPC.disconnect();
  });
};

// IPC Handlers
ipcMain.handle("open-directory", async () => {
  const result = await dialog.showOpenDialog({
    properties: ["openDirectory"],
  });

  if (result.canceled || result.filePaths.length === 0) {
    return null;
  }

  registerRoot(result.filePaths[0]);
  registerRoot(result.filePaths[0]);
  return result.filePaths[0];
});

ipcMain.handle("detect-instance", async (_event, instancePath) => {
  try {
    const detector = new InstanceDetector();
    const instance = await detector.detectInstance(instancePath);
    registerRoot(instancePath);

    // Return minimal serializable object
    return {
      success: true,
      instance: {
        path: String(instance.path || ""),
        name: String(instance.name || ""),
        minecraftVersion: String(instance.minecraftVersion || "Unknown"),
        loader: {
          type: String(instance.loader?.type || "vanilla"),
          version: String(instance.loader?.version || "Unknown"),
        },
        launcher: instance.launcher ? String(instance.launcher) : undefined,
        modpack: instance.modpack
          ? {
              source: String(instance.modpack.source || "custom"),
              name: String(instance.modpack.name || ""),
              version: String(instance.modpack.version || ""),
              author: instance.modpack.author ? String(instance.modpack.author) : undefined,
              projectId: instance.modpack.projectId
                ? String(instance.modpack.projectId)
                : undefined,
            }
          : undefined,
        modsFolder: String(instance.modsFolder || ""),
        configFolder: String(instance.configFolder || ""),
        defaultConfigsFolder: instance.defaultConfigsFolder
          ? String(instance.defaultConfigsFolder)
          : undefined,
        serverConfigFolder: instance.serverConfigFolder
          ? String(instance.serverConfigFolder)
          : undefined,
        totalMods: Number(instance.totalMods || 0),
        lastAccessed: Number(instance.lastAccessed || Date.now()),
      },
    };
  } catch (error) {
    return {
      success: false,
      error: String((error as Error)?.message || "Unknown error"),
    };
  }
});

ipcMain.handle("scan-mods", async (_event, instancePath) => {
  try {
    assertPathAllowed(instancePath);
    const scanner = new JarScanner();
    const modsPath = path.join(instancePath, "mods");
    const mods = await scanner.scanModsFolder(modsPath);

    const configPath = path.join(instancePath, "config");
    const defaultConfigsPath = path.join(instancePath, "defaultconfigs");

    // Get server config folder (first world's serverconfig)
    let serverConfigPath = null;
    try {
      const savesPath = path.join(instancePath, "saves");
      const saves = await fs.readdir(savesPath);
      if (saves.length > 0) {
        const firstWorld = saves[0];
        const potentialServerConfigPath = path.join(savesPath, firstWorld, "serverconfig");
        try {
          await fs.access(potentialServerConfigPath);
          serverConfigPath = potentialServerConfigPath;
        } catch {}
      }
    } catch {}

    // Helper to check if file matches mod
    const matchesModId = (fileName: string, modId: string): boolean => {
      const baseName = fileName.replace(/\.(toml|json5?|txt)$/, "");
      const patterns = [
        baseName === modId,
        baseName === `${modId}-client`,
        baseName === `${modId}-common`,
        baseName === `${modId}-server`,
        baseName.startsWith(`${modId}-`),
        baseName.startsWith(modId) && /^[_-]/.test(baseName.slice(modId.length)),
      ];
      return patterns.some((match) => match);
    };

    // Scan for config files for each mod
    const serializedMods = await Promise.all(
      mods.map(async (mod) => {
        const configFiles: { path: string; filename: string; format: string }[] = [];
        const modId = String(mod.modId || "");

        // Check main config folder
        try {
          const files = await fs.readdir(configPath);
          for (const file of files) {
            if (
              (file.endsWith(".toml") || file.endsWith(".json") || file.endsWith(".json5")) &&
              matchesModId(file, modId)
            ) {
              configFiles.push({
                path: path.join(configPath, file),
                filename: file,
                format: file.split(".").pop() || "toml",
              });
            }
          }
        } catch {}

        // Check defaultconfigs folder
        try {
          const files = await fs.readdir(defaultConfigsPath);
          for (const file of files) {
            if (
              (file.endsWith(".toml") || file.endsWith(".json") || file.endsWith(".json5")) &&
              matchesModId(file, modId)
            ) {
              configFiles.push({
                path: path.join(defaultConfigsPath, file),
                filename: file,
                format: file.split(".").pop() || "toml",
              });
            }
          }
        } catch {}

        // Check serverconfig folder
        if (serverConfigPath) {
          try {
            const files = await fs.readdir(serverConfigPath);
            for (const file of files) {
              const matches = matchesModId(file, modId);
              if (
                (file.endsWith(".toml") || file.endsWith(".json") || file.endsWith(".json5")) &&
                matches
              ) {
                configFiles.push({
                  path: path.join(serverConfigPath, file),
                  filename: file,
                  format: file.split(".").pop() || "toml",
                });
              }
            }
          } catch (err) {}
        }

        return {
          modId,
          name: String(mod.name || ""),
          version: String(mod.version || ""),
          description: mod.description ? String(mod.description) : undefined,
          authors: Array.isArray(mod.authors)
            ? mod.authors.map((a: string | { name: string }) =>
                typeof a === "string" ? a : String(a)
              )
            : undefined,
          homepage: mod.homepage ? String(mod.homepage) : undefined,
          sources: mod.sources ? String(mod.sources) : undefined,
          license: mod.license ? String(mod.license) : undefined,
          icon: mod.icon ? String(mod.icon) : undefined,
          jarPath: String(mod.jarPath || ""),
          loader: String(mod.loader || "forge"),
          configFiles,
          isFavorite: false,
        };
      })
    );

    return {
      success: true,
      mods: serializedMods,
    };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : String(error),
      mods: [],
    };
  }
});

ipcMain.handle("detect-launcher", async (_event, instancePath: string) => {
  try {
    const jarLoader = JarLoaderService.getInstance();
    const launcherType = await jarLoader.detectLauncher(instancePath);
    return { success: true, launcher: launcherType };
  } catch (error) {
    console.error("Error detecting launcher:", error);
    return { success: false, launcher: "unknown" };
  }
});

ipcMain.handle("get-server-config-folder", async (_event, instancePath: string) => {
  try {
    const savesPath = path.join(instancePath, "saves");
    const saves = await fs.readdir(savesPath);

    if (saves.length === 0) {
      return null;
    }

    // Get the first world's serverconfig folder
    const firstWorld = saves[0];
    const serverConfigPath = path.join(savesPath, firstWorld, "serverconfig");

    // Check if serverconfig exists
    try {
      await fs.access(serverConfigPath);
      return serverConfigPath;
    } catch {
      return null;
    }
  } catch (error) {
    console.error("Error getting server config folder:", error);
    return null;
  }
});

ipcMain.handle("instance:migrateAllServerConfigs", async (_event, instancePath: string) => {
  try {
    const savesPath = path.join(instancePath, "saves");
    const defaultConfigsPath = path.join(instancePath, "defaultconfigs");

    // Ensure defaultconfigs folder exists
    await fs.mkdir(defaultConfigsPath, { recursive: true });

    // Get all worlds
    const saves = await fs.readdir(savesPath);

    let migratedCount = 0;
    const errors: string[] = [];

    for (const worldName of saves) {
      const serverConfigPath = path.join(savesPath, worldName, "serverconfig");

      // Check if serverconfig exists
      try {
        await fs.access(serverConfigPath);
      } catch {
        continue; // No serverconfig in this world
      }

      // Read all files in serverconfig
      const configFiles = await fs.readdir(serverConfigPath);

      for (const fileName of configFiles) {
        const sourcePath = path.join(serverConfigPath, fileName);
        const destPath = path.join(defaultConfigsPath, fileName);

        // Check if it's a file
        const stats = await fs.stat(sourcePath);
        if (!stats.isFile()) continue;

        try {
          // Copy file to defaultconfigs
          await fs.copyFile(sourcePath, destPath);

          // Delete original file
          await fs.unlink(sourcePath);

          migratedCount++;
        } catch (error) {
          errors.push(
            `Failed to migrate ${fileName}: ${error instanceof Error ? error.message : String(error)}`
          );
        }
      }
    }

    return {
      success: true,
      migratedCount,
      errors: errors.length > 0 ? errors : undefined,
    };
  } catch (error) {
    console.error("Error migrating server configs:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
});

ipcMain.handle("read-config", async (_event, configPath: string) => {
  try {
    assertPathAllowed(configPath);
    const content = await fs.readFile(configPath, "utf-8");
    return { success: true, content };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : String(error) };
  }
});

ipcMain.handle("write-config", async (_event, configPath: string, content: string) => {
  try {
    assertWritablePath(configPath);
    await fs.writeFile(configPath, content, "utf-8");
    return { success: true };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : String(error) };
  }
});

app.whenReady().then(() => {
  createWindow();
  discordRPC.initialize();

  // Initialize auto-updater
  if (mainWindow) {
    updateChecker.initialize(mainWindow);
    // Check for updates on startup
    updateChecker.checkForUpdates();
  }

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on("window-all-closed", () => {
  discordRPC.disconnect();
  if (process.platform !== "darwin") {
    app.quit();
  }
});

// IPC Handlers
ipcMain.handle("dialog:openDirectory", async () => {
  if (!mainWindow) return null;

  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ["openDirectory"],
    title: "Select Minecraft Instance Folder",
  });

  if (result.canceled || result.filePaths.length === 0) {
    return null;
  }

  registerRoot(result.filePaths[0]);
  return result.filePaths[0];
});

ipcMain.handle("fs:readFile", async (_event, filePath: string) => {
  try {
    assertPathAllowed(filePath);
    const content = await fs.readFile(filePath, "utf-8");
    return { success: true, content };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : String(error) };
  }
});

ipcMain.handle("fs:writeFile", async (_event, filePath: string, content: string) => {
  try {
    assertWritablePath(filePath);
    await fs.writeFile(filePath, content, "utf-8");
    return { success: true };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : String(error) };
  }
});

ipcMain.handle("fs:readdir", async (_event, dirPath: string) => {
  try {
    assertPathAllowed(dirPath);
    const files = await fs.readdir(dirPath);
    return { success: true, files };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : String(error) };
  }
});

// Recursive directory reader for config files
ipcMain.handle(
  "fs:readdirRecursive",
  async (_event, dirPath: string, options?: { extensions?: string[]; maxDepth?: number }) => {
    assertPathAllowed(dirPath);
    const extensions = options?.extensions || [
      ".toml",
      ".json",
      ".json5",
      ".yml",
      ".yaml",
      ".cfg",
      ".properties",
      ".conf",
      ".ini",
      ".snbt",
    ];
    const maxDepth = options?.maxDepth || 5;

    const files: { path: string; relativePath: string }[] = [];

    async function scan(currentPath: string, depth: number, relativePath: string = "") {
      if (depth > maxDepth) return;

      try {
        const entries = await fs.readdir(currentPath, { withFileTypes: true });

        for (const entry of entries) {
          const fullPath = path.join(currentPath, entry.name);
          const relPath = relativePath ? `${relativePath}/${entry.name}` : entry.name;

          if (entry.isDirectory()) {
            // Recursively scan subdirectories
            await scan(fullPath, depth + 1, relPath);
          } else if (entry.isFile()) {
            // Check if file has one of the target extensions
            const hasValidExtension = extensions.some((ext) =>
              entry.name.toLowerCase().endsWith(ext)
            );
            if (hasValidExtension) {
              files.push({
                path: fullPath,
                relativePath: relPath,
              });
            }
          }
        }
      } catch (error) {
        // Skip directories we can't read
        console.error(`Error scanning ${currentPath}:`, error);
      }
    }

    try {
      await scan(dirPath, 0);
      return { success: true, files };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
        files: [],
      };
    }
  }
);

ipcMain.handle("fs:stat", async (_event, filePath: string) => {
  try {
    assertPathAllowed(filePath);
    const stats = await fs.stat(filePath);
    return {
      success: true,
      stats: {
        isFile: stats.isFile(),
        isDirectory: stats.isDirectory(),
        size: stats.size,
        mtime: stats.mtime.getTime(), // Convert Date to timestamp
      },
    };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : String(error) };
  }
});

ipcMain.handle("fs:deleteFile", async (_event, filePath: string) => {
  try {
    assertWritablePath(filePath);
    await fs.unlink(filePath);
    return { success: true };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : String(error) };
  }
});

ipcMain.handle("fs:joinPath", async (_event, ...paths: string[]) => {
  try {
    return path.join(...paths);
  } catch (error) {
    throw new Error(
      `Failed to join paths: ${error instanceof Error ? error.message : String(error)}`
    );
  }
});

ipcMain.handle("fs:fileExists", async (_event, filePath: string) => {
  try {
    assertPathAllowed(filePath);
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
});

ipcMain.handle("fs:listDirectory", async (_event, dirPath: string) => {
  try {
    assertPathAllowed(dirPath);
    const entries = await fs.readdir(dirPath, { withFileTypes: true });
    return entries
      .filter((entry) => entry.isFile() || entry.isDirectory())
      .map((entry) => entry.name);
  } catch (error) {
    throw new Error(
      `Failed to list directory: ${error instanceof Error ? error.message : String(error)}`
    );
  }
});

ipcMain.handle("instance:detect", async (_event, instancePath: string) => {
  try {
    const detector = new InstanceDetector();
    const instance = await detector.detectInstance(instancePath);
    registerRoot(instancePath);

    // Detect launcher type
    const jarService = JarLoaderService.getInstance();
    const launcherType = await jarService.detectLauncher(instancePath);

    // Create completely new plain object with strict serialization
    const plainInstance = {
      path: String(instance.path || ""),
      name: String(instance.name || ""),
      minecraftVersion: String(instance.minecraftVersion || "Unknown"),
      loader: {
        type: String(instance.loader?.type || "vanilla"),
        version: String(instance.loader?.version || "Unknown"),
      },
      modpack: instance.modpack
        ? {
            source: String(instance.modpack.source || "custom"),
            name: String(instance.modpack.name || ""),
            version: String(instance.modpack.version || ""),
            author: instance.modpack.author ? String(instance.modpack.author) : undefined,
            projectId: instance.modpack.projectId ? String(instance.modpack.projectId) : undefined,
          }
        : undefined,
      modsFolder: String(instance.modsFolder || ""),
      configFolder: String(instance.configFolder || ""),
      defaultConfigsFolder: String(instance.defaultConfigsFolder || ""),
      serverConfigFolder: String(instance.serverConfigFolder || ""),
      totalMods: Number(instance.totalMods || 0),
      lastAccessed: Number(instance.lastAccessed || Date.now()),
    };

    // Test serialization before returning
    try {
      JSON.stringify(plainInstance);
    } catch (e) {
      throw new Error("Instance data contains non-serializable objects");
    }

    return { success: true, instance: plainInstance, launcherType };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : String(error) };
  }
});

ipcMain.handle("mods:scan", async (_event, modsFolder: string) => {
  try {
    assertPathAllowed(modsFolder);
    const scanner = new JarScanner();
    const mods = await scanner.scanModsFolder(modsFolder);

    // Create minimal objects with strict type checking
    const serializedMods = mods.map((mod) => {
      // Extract only safe, serializable properties
      const safeMod = {
        modId: String(mod.modId || ""),
        name: String(mod.name || ""),
        version: String(mod.version || ""),
        description: mod.description ? String(mod.description) : undefined,
        authors: Array.isArray(mod.authors)
          ? mod.authors.map((a: string | { name: string }) =>
              typeof a === "string" ? a : String(a)
            )
          : undefined,
        homepage: mod.homepage ? String(mod.homepage) : undefined,
        sources: mod.sources ? String(mod.sources) : undefined,
        license: mod.license ? String(mod.license) : undefined,
        icon: mod.icon && typeof mod.icon === "string" ? String(mod.icon) : undefined,
        jarPath: String(mod.jarPath || ""),
        loader: String(mod.loader || "forge"),
        configFiles: [],
        isFavorite: false,
      };

      // Test JSON serialization
      try {
        JSON.stringify(safeMod);
        return safeMod;
      } catch (e) {
        return {
          modId: String(mod.modId || ""),
          name: String(mod.name || ""),
          version: String(mod.version || ""),
          jarPath: String(mod.jarPath || ""),
          loader: "forge",
          configFiles: [],
          isFavorite: false,
        };
      }
    });

    return { success: true, mods: serializedMods };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : String(error),
      mods: [],
    };
  }
});

ipcMain.handle("jar:extractIcon", async (_event, jarPath: string, iconPath: string) => {
  try {
    assertPathAllowed(jarPath);
    const scanner = new JarScanner();
    const iconData = await scanner.extractIcon(jarPath, iconPath);
    return { success: true, iconData };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : String(error) };
  }
});

ipcMain.handle("app:getPath", async (_event, name: string) => {
  try {
    if (!ALLOWED_APP_PATHS.has(name)) throw new Error(`Path "${name}" is not available`);
    const appPath = app.getPath(name as any);
    return { success: true, path: appPath };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : String(error) };
  }
});

ipcMain.handle("app:getVersion", async () => {
  return app.getVersion();
});

interface ModrinthSearchResult {
  hits: Array<{
    project_id: string;
    slug: string;
    title: string;
    description: string;
    icon_url?: string;
    downloads: number;
    follows: number;
    categories?: string[];
    versions?: string[];
    date_created: string;
    date_modified: string;
    license?: { name: string };
  }>;
}

interface ModrinthProject {
  id: string;
  slug: string;
  title: string;
  description: string;
  icon_url?: string;
  downloads: number;
  followers: number;
  categories?: string[];
  versions?: string[];
  published: string;
  updated: string;
  license?: { name: string };
  source_url?: string;
  wiki_url?: string;
  issues_url?: string;
  discord_url?: string;
}

ipcMain.handle("modrinth:search", async (_event, query: string) => {
  try {
    const response = await fetch(
      `https://api.modrinth.com/v2/search?query=${encodeURIComponent(query)}&limit=1`
    );
    if (!response.ok) {
      return { success: false, error: `Search failed: ${response.status}` };
    }
    const data = (await response.json()) as ModrinthSearchResult;
    if (data.hits && data.hits.length > 0) {
      return { success: true, mod: data.hits[0] };
    }
    return { success: false, error: "No results" };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : "Unknown error";
    return { success: false, error: errorMessage };
  }
});

ipcMain.handle("modrinth:getProject", async (_event, idOrSlug: string) => {
  try {
    const response = await fetch(`https://api.modrinth.com/v2/project/${idOrSlug}`);
    if (!response.ok) {
      return { success: false, error: `Project not found: ${response.status}` };
    }
    const data = (await response.json()) as ModrinthProject;
    // Return only serializable data
    return { success: true, project: JSON.parse(JSON.stringify(data)) };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : "Unknown error";
    return { success: false, error: errorMessage };
  }
});

// Returns the new (isolated) backup directory stored in app userData.
function getInstanceBackupDir(instancePath: string): string {
  const hash = createHash("sha1").update(instancePath).digest("hex").slice(0, 8);
  const name = path.basename(instancePath).replace(/[^a-zA-Z0-9_-]/g, "_");
  return path.join(app.getPath("userData"), "backups", `${name}-${hash}`);
}

// Legacy location — kept for backwards compatibility (read/restore/delete still work).
function getLegacyBackupDir(instancePath: string): string {
  return path.join(instancePath, ".mced-backups");
}

// Resolves a backup filename safely, rejecting any path traversal attempts.
function resolveBackupFile(backupDir: string, backupId: string): string {
  const safeId = path.basename(backupId); // strip any directory components
  const resolved = path.resolve(backupDir, safeId);
  if (!resolved.startsWith(path.resolve(backupDir) + path.sep)) {
    throw new Error("Invalid backup ID");
  }
  return resolved;
}

async function readBackupsFromDir(backupDir: string): Promise<object[]> {
  try {
    await fs.access(backupDir);
  } catch {
    return [];
  }
  const files = await fs.readdir(backupDir);
  const backups = [];
  for (const file of files) {
    if (!file.endsWith(".zip")) continue;
    const match = file.match(/backup-(\d+)-(.+)\.zip/);
    if (!match) continue;
    try {
      const stats = await fs.stat(path.join(backupDir, file));
      backups.push({
        id: file,
        timestamp: parseInt(match[1]),
        name: match[2].replace(/-/g, " "),
        size: stats.size,
        configCount: 0,
      });
    } catch {}
  }
  return backups;
}

// Backup management
ipcMain.handle("backup:list", async (_event, instancePath: string) => {
  try {
    assertPathAllowed(instancePath);
    const [newBackups, legacyBackups] = await Promise.all([
      readBackupsFromDir(getInstanceBackupDir(instancePath)),
      readBackupsFromDir(getLegacyBackupDir(instancePath)),
    ]);
    const all = [...newBackups, ...legacyBackups] as { timestamp: number }[];
    return all.sort((a, b) => b.timestamp - a.timestamp);
  } catch (error) {
    return [];
  }
});

ipcMain.handle("backup:create", async (_event, instancePath: string, name?: string) => {
  try {
    assertPathAllowed(instancePath);
    const AdmZip = require("adm-zip");
    const zip = new AdmZip();

    const backupDir = getInstanceBackupDir(instancePath);

    await fs.mkdir(backupDir, { recursive: true });

    const timestamp = Date.now();
    const backupName = name || `Backup-${new Date(timestamp).toISOString().split("T")[0]}`;
    const backupFile = path.join(backupDir, `backup-${timestamp}-${backupName.replace(/ /g, "-")}.zip`);

    // Add config/ folder with prefix preserved
    const configDir = path.join(instancePath, "config");
    try { await fs.access(configDir); zip.addLocalFolder(configDir, "config"); } catch {}

    // Add kubejs/ folder if it exists
    const kubejsDir = path.join(instancePath, "kubejs");
    try { await fs.access(kubejsDir); zip.addLocalFolder(kubejsDir, "kubejs"); } catch {}

    // Add defaultconfigs/ if it exists
    const defaultConfigsDir = path.join(instancePath, "defaultconfigs");
    try { await fs.access(defaultConfigsDir); zip.addLocalFolder(defaultConfigsDir, "defaultconfigs"); } catch {}

    zip.writeZip(backupFile);

    return { success: true };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : String(error) };
  }
});

ipcMain.handle("clear-api-cache", async () => {
  try {
    const cacheDir = path.join(app.getPath("userData"), "api-cache");
    await fs.rm(cacheDir, { recursive: true, force: true });
    await fs.mkdir(cacheDir, { recursive: true });
    return { success: true };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : String(error) };
  }
});

ipcMain.handle("backup:restore", async (_event, instancePath: string, backupId: string) => {
  try {
    assertPathAllowed(instancePath);
    const AdmZip = require("adm-zip");
    const configDir = path.join(instancePath, "config");

    // Resolve file from new location first, fall back to legacy
    const newDir = getInstanceBackupDir(instancePath);
    const legacyDir = getLegacyBackupDir(instancePath);
    let backupFile: string;
    try {
      backupFile = resolveBackupFile(newDir, backupId);
      await fs.access(backupFile);
    } catch {
      backupFile = resolveBackupFile(legacyDir, backupId);
      await fs.access(backupFile); // throws if not found in legacy either
    }

    const zip = new AdmZip(backupFile);
    // Extract to instance root so config/, kubejs/, defaultconfigs/ are all restored correctly
    zip.extractAllTo(instancePath, true);

    return { success: true };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : String(error) };
  }
});

ipcMain.handle("load-config-profile", async (_event, profileId: string) => {
  try {
    const profilesPath = path.join(app.getPath("userData"), "profiles.json");
    const profilesData = await fs.readFile(profilesPath, "utf-8");
    const profiles = JSON.parse(profilesData);
    const profile = profiles.find((p: { id: string }) => p.id === profileId);

    if (!profile) {
      throw new Error("Profile not found");
    }

    // Apply profile configs
    for (const [configPath, configData] of Object.entries(profile.configs)) {
      await fs.writeFile(configPath, JSON.stringify(configData, null, 2));
    }

    return { success: true };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : String(error) };
  }
});

ipcMain.handle("backup:delete", async (_event, instancePath: string, backupId: string) => {
  try {
    assertPathAllowed(instancePath);
    // Try new location first, fall back to legacy
    const newDir = getInstanceBackupDir(instancePath);
    const legacyDir = getLegacyBackupDir(instancePath);
    let backupFile: string;
    try {
      backupFile = resolveBackupFile(newDir, backupId);
      await fs.access(backupFile);
    } catch {
      backupFile = resolveBackupFile(legacyDir, backupId);
    }
    await fs.unlink(backupFile);
    return { success: true };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : String(error) };
  }
});

ipcMain.handle("backup:rename", async (_event, instancePath: string, backupId: string, newName: string) => {
  try {
    assertPathAllowed(instancePath);
    // Try new location first, fall back to legacy
    const newDir = getInstanceBackupDir(instancePath);
    const legacyDir = getLegacyBackupDir(instancePath);
    let backupDir: string;
    try {
      const candidate = resolveBackupFile(newDir, backupId);
      await fs.access(candidate);
      backupDir = newDir;
    } catch {
      backupDir = legacyDir;
    }
    const oldFile = resolveBackupFile(backupDir, backupId);

    const match = backupId.match(/^backup-(\d+)-/);
    const timestamp = match ? match[1] : String(Date.now());

    const newId = `backup-${timestamp}-${newName.replace(/ /g, "-")}.zip`;
    const newFile = path.join(backupDir, newId);

    await fs.rename(oldFile, newFile);
    return { success: true, newId };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : String(error) };
  }
});

// Open file in external editor
ipcMain.handle("open-in-editor", async (_event, filePath: string, editorCommand?: string) => {
  try {
    assertPathAllowed(filePath);
    // No shell: the command is split into argv and run directly, so a crafted
    // path or editor string cannot chain extra commands.
    if (editorCommand && editorCommand.trim()) {
      const [bin, ...args] = parseEditorCommand(editorCommand.trim());
      await execFileAsync(bin, [...args, filePath]);
    } else {
      const editors = ["code", "code-insiders", "cursor", "subl", "atom", "notepad++"];
      let opened = false;
      for (const editor of editors) {
        try {
          await execFileAsync(editor, [filePath]);
          opened = true;
          break;
        } catch {
          continue;
        }
      }
      if (!opened) {
        const err = await shell.openPath(filePath);
        if (err) throw new Error(err);
      }
    }
    return { success: true };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : String(error) };
  }
});

// Discord RPC Handlers
ipcMain.handle("discord:set-enabled", async (_event, enabled: boolean) => {
  try {
    discordRPC.setEnabled(enabled);
    return { success: true };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : String(error) };
  }
});

ipcMain.handle("discord:set-instance", async (_event, instanceName: string) => {
  try {
    discordRPC.setInstanceName(instanceName);
    return { success: true };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : String(error) };
  }
});

ipcMain.handle(
  "discord:set-mod",
  async (_event, modName: string, modCount: number, configFileName?: string) => {
    try {
      discordRPC.setModInfo(modName, modCount, configFileName);
      return { success: true };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : String(error) };
    }
  }
);

ipcMain.handle("discord:clear-mod", async () => {
  try {
    discordRPC.clearModInfo();
    return { success: true };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : String(error) };
  }
});

ipcMain.handle("discord:clear-instance", async () => {
  try {
    discordRPC.clearInstance();
    return { success: true };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : String(error) };
  }
});

// External Links
ipcMain.handle("shell:openExternal", async (_event, url: string) => {
  try {
    if (!isSafeExternalUrl(url, app.getPath("temp"))) {
      throw new Error("Blocked: only http(s) links can be opened");
    }
    await shell.openExternal(url);
    return { success: true };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : String(error) };
  }
});

// ===== Game Launcher Handlers =====

const launchService = new LaunchService();

launchService.on('log', (data) => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('game:log', data);
  }
});

ipcMain.handle(
  "game:launch",
  async (
    _event,
    instancePath: string,
    launcher: string,
    mcVersion: string,
    loaderVersion: string,
    jvmXmx: number = 4096,
    jvmXms: number = 1024
  ) => {
    try {
      const result = await launchService.launch(instancePath, launcher, mcVersion, loaderVersion, jvmXmx, jvmXms);
      return result;
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : String(error) };
    }
  }
);

ipcMain.handle("game:kill", async (_event, instancePath: string) => {
  try {
    const killed = LaunchService.kill(instancePath);
    return { success: killed };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : String(error) };
  }
});

ipcMain.handle("game:isRunning", async (_event, instancePath: string) => {
  return LaunchService.isRunning(instancePath);
});

ipcMain.handle("game:getRunning", async () => {
  return LaunchService.getRunningInstances();
});

// Update Checker Handler
ipcMain.handle("check-for-updates", async () => {
  try {
    const updateInfo = await updateChecker.checkForUpdates();
    return { success: true, updateInfo };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : String(error) };
  }
});

ipcMain.handle("download-update", async () => {
  try {
    await updateChecker.downloadUpdate();
    return { success: true };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : String(error) };
  }
});

ipcMain.handle("install-update", async () => {
  try {
    updateChecker.quitAndInstall();
    return { success: true };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : String(error) };
  }
});

registerContentHandlers();
registerRemoteHandlers();
