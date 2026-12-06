import { app,ipcMain } from "electron";
import { registerRoot,assertPathAllowed,ALLOWED_APP_PATHS } from "../security";
import { JarScanner } from "../jar-scanner";
import { InstanceDetector } from "../instance-detector";
import { JarLoaderService } from "../services/JarLoaderService";

export function registerInstanceHandlers(): void {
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

ipcMain.handle("jar:configHints", async (_event, jarPath: string, modId: string) => {
  try {
    assertPathAllowed(jarPath);
    if (typeof modId !== "string" || modId.length > 128) throw new Error("Invalid mod id");
    const info = await new JarScanner().extractConfigInfo(jarPath, modId);
    return { success: true, ...info };
  } catch (error) {
    return { success: false, hints: {}, bundled: [], fields: {}, error: error instanceof Error ? error.message : String(error) };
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
}
