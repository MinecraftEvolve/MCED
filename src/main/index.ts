import { app,BrowserWindow,dialog,ipcMain,shell } from "electron";
import path from "path";
import { promises as fs } from "fs";
import { execFile } from "child_process";
import {
assertPathAllowed,isSafeExternalUrl,parseEditorCommand,
allowExactFile
} from "./security";
import { discordRPC } from "./DiscordRPC";
import { updateChecker } from "./UpdateChecker";
import { JarLoaderService } from "./services/JarLoaderService";
import { registerContentHandlers } from "./ipc/content";
import { registerBackupHandlers } from "./ipc/backup";
import { registerFileHandlers } from "./ipc/files";
import { registerInstanceHandlers } from "./ipc/instance";
import { registerModrinthHandlers } from "./ipc/modrinth";
import { registerMiscHandlers } from "./ipc/misc";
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

  // The renderer blocks unload while there are unsaved edits; let the user decide.
  mainWindow.webContents.on("will-prevent-unload", (event) => {
    const choice = dialog.showMessageBoxSync(mainWindow!, {
      type: "warning",
      buttons: ["Keep editing", "Discard changes and close"],
      defaultId: 0,
      cancelId: 0,
      title: "Unsaved changes",
      message: "You have unsaved changes.",
      detail: "If you close now, they will be lost.",
    });
    if (choice === 1) event.preventDefault(); // preventDefault here means: proceed with unloading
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

// Reveal a file in the system file manager
ipcMain.handle("show-in-folder", (_event, filePath: string) => {
  try {
    assertPathAllowed(filePath);
    shell.showItemInFolder(filePath);
    return { success: true };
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

registerFileHandlers(() => mainWindow);
registerInstanceHandlers();
registerModrinthHandlers();
registerBackupHandlers();
registerMiscHandlers(() => mainWindow);
registerContentHandlers();
registerRemoteHandlers();
