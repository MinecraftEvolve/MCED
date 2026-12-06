import { ipcMain, app } from "electron";
import path from "path";
import { promises as fs } from "fs";
import { createHash } from "crypto";
import { assertPathAllowed } from "../security";

/** Config backups (zip snapshots in userData), restore, and config profiles. */
export function registerBackupHandlers(): void {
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
}
