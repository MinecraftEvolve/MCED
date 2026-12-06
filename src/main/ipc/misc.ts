import { ipcMain, app, shell, BrowserWindow } from "electron";
import { discordRPC } from "../DiscordRPC";
import { updateChecker } from "../UpdateChecker";
import { LaunchService } from "../LaunchService";
import { isSafeExternalUrl } from "../security";

/** Discord presence, external links, game launching and auto-update. */
export function registerMiscHandlers(getMainWindow: () => BrowserWindow | null): void {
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
  if (getMainWindow() && !getMainWindow()!.isDestroyed()) {
    getMainWindow()!.webContents.send('game:log', data);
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
}
