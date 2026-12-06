import { BrowserWindow,dialog,ipcMain } from "electron";
import path from "path";
import { promises as fs } from "fs";
import { registerRoot,assertPathAllowed,assertWritablePath } from "../security";

export function registerFileHandlers(getWindow: () => BrowserWindow | null): void {
// IPC Handlers
ipcMain.handle("dialog:openDirectory", async () => {
  const mainWindow = getWindow();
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
    // The team-shared folder (.mced/, including .mced/profiles) is created on first use; nothing else is.
    if (path.dirname(filePath).split(path.sep).includes(".mced")) {
      await fs.mkdir(path.dirname(filePath), { recursive: true });
    }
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
}
