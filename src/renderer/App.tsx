import { useState,useEffect,useRef,useCallback } from "react";
import { useAppStore } from "./store";
import { useSettingsStore } from "./store/settingsStore";
import { useStatsStore } from "./store/statsStore";
import { useChangelogStore } from "./store/changelogStore";
import { useChangeTrackingStore } from "./store/changeTrackingStore";
import { NotificationProvider } from "./components/common/Notifications";
import { CommandPalette } from "./components/CommandPalette";
import { ProfileManager } from "./components/ProfileManager";
import { Loader2,Settings as SettingsIcon,FolderOpen,Play,Clock,CheckCircle,XCircle,Server } from "lucide-react";
import { Header } from "./components/Header";
import { Sidebar } from "./components/Sidebar";
import { MainPanel } from "./components/MainPanel";
import { StatusBar } from "./components/StatusBar";
import { SmartSearch } from "./components/SmartSearch";
import { Settings } from "./components/Settings";
import { UpdateNotification } from "./components/UpdateNotification";
import { StatsModal } from "./components/StatsModal";
import { ChangelogViewer } from "./components/ChangelogViewer";
import { LauncherIcon } from "./components/LauncherIcon";
import { requestGoto } from "./services/gotoSetting";
import { smartSearchService } from "./services/SmartSearchService";
import { configService } from "./services/ConfigService";
import { updateCheckerService } from "./services/UpdateCheckerService";
import modrinthAPI from "./services/api/ModrinthAPI";
import curseForgeAPI from "./services/api/CurseForgeAPI";
import { ModInfo } from "../shared/types/mod.types";
import { useKeyboardShortcuts } from "./hooks/useKeyboardShortcuts";

const SERVER_FILES_MOD_ID = "__server_files__";
const SERVER_ICON =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#9ca3af" stroke-width="1.8"><rect x="3" y="4" width="18" height="7" rx="1.5"/><rect x="3" y="13" width="18" height="7" rx="1.5"/><circle cx="7" cy="7.5" r=".6"/><circle cx="7" cy="16.5" r=".6"/></svg>'
  );

const OTHER_CONFIGS_MOD_ID = "__other_configs__";

async function associateConfigsWithMods(
  mods: ModInfo[],
  instancePath: string,
  defaultConfigsFolder?: string,
  serverConfigFolder?: string,
  configFolder?: string
): Promise<ModInfo[]> {
  try {
    // One scan of the config folders; every file goes to its best-matching mod.
    const { byMod, other } = await configService.loadInstanceConfigs(
      instancePath,
      mods.map((m) => m.modId),
      { configFolder, defaultConfigsFolder, serverConfigFolder }
    );
    const modsWithConfigs: ModInfo[] = mods.map((mod) => ({
      ...mod,
      configFiles: byMod.get(mod.modId) ?? [],
    }));
    if (other.length > 0) {
      modsWithConfigs.push({
        modId: OTHER_CONFIGS_MOD_ID,
        name: "Other Configs",
        version: "",
        description: "Config files that don't belong to a detected mod",
        jarPath: "",
        loader: "forge",
        icon: SERVER_ICON,
        configFiles: other,
      } as ModInfo);
    }
    // Synthetic entry for root-level server files (server.properties, bukkit.yml, ...)
    const serverFiles = await configService.loadServerFiles(instancePath);
    if (serverFiles.length > 0) {
      modsWithConfigs.push({
        modId: SERVER_FILES_MOD_ID,
        name: "Server Files",
        version: "",
        description: "server.properties and other files from the server root",
        jarPath: "",
        loader: "forge",
        icon: SERVER_ICON,
        configFiles: serverFiles,
      } as ModInfo);
    }
    return modsWithConfigs;
  } catch (error) {
    return mods;
  }
}

async function enrichModsWithIcons(
  mods: ModInfo[],
  preferCurseForge: boolean = false
): Promise<ModInfo[]> {
  const enrichedMods = await Promise.all(
    mods.map(async (mod) => {
      if (mod.icon) {
        return mod;
      }

      try {
        if (preferCurseForge) {
          const curseForgeMod = await curseForgeAPI.searchMod(mod.modId);
          if (curseForgeMod && curseForgeMod.logo) {
            return { ...mod, icon: curseForgeMod.logo.url };
          }

          if (mod.name && mod.name !== mod.modId) {
            const curseForgeMod2 = await curseForgeAPI.searchMod(mod.name);
            if (curseForgeMod2 && curseForgeMod2.logo) {
              return { ...mod, icon: curseForgeMod2.logo.url };
            }
          }
        }

        const modrinthMod = await modrinthAPI.searchMod(mod.modId);
        if (modrinthMod && modrinthMod.icon_url) {
          return { ...mod, icon: modrinthMod.icon_url };
        }

        if (mod.name && mod.name !== mod.modId) {
          const modrinthMod2 = await modrinthAPI.searchMod(mod.name);
          if (modrinthMod2 && modrinthMod2.icon_url) {
            return { ...mod, icon: modrinthMod2.icon_url };
          }
        }
      } catch (error) {
        // Failed to fetch icon
      }

      return mod;
    })
  );

  return enrichedMods;
}

function App() {
  const {
    currentInstance,
    setCurrentInstance,
    setMods,
    setIsLoading,
    isLoading,
    mods,
    recentInstances,
    addRecentInstance,
    setLauncherType,
    viewMode,
    setViewMode,
    setSelectedMod,
    hasUnsavedChanges,
  } = useAppStore();
  const { settings } = useSettingsStore();
  const { changes } = useChangeTrackingStore();
  const { startSession, endSession } = useStatsStore();
  const { startSession: startChangelogSession } = useChangelogStore();
  const [, setError] = useState<string | null>(null);
  const [launchingPath, setLaunchingPath] = useState<string | null>(null);
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showToast = useCallback((message: string, type: 'success' | 'error' = 'success') => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToast({ message, type });
    toastTimer.current = setTimeout(() => setToast(null), 3500);
  }, []);
  const [showSearch, setShowSearch] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showStats, setShowStats] = useState(false);
  const [showChangelog, setShowChangelog] = useState(false);
  const [showPalette, setShowPalette] = useState(false);
  const [showProfiles, setShowProfiles] = useState(false);

  useEffect(() => {
    if (settings.curseForgeApiKey) {
      curseForgeAPI.setApiKey(settings.curseForgeApiKey);
    }
  }, [settings.curseForgeApiKey]);

  // MCP server lifecycle
  useEffect(() => {
    if (settings.mcpServerEnabled) {
      window.api.mcpStart(settings.mcpServerPort ?? 25582).catch(() => {});
    } else {
      window.api.mcpStop?.().catch(() => {});
    }
    return () => { window.api.mcpStop?.().catch(() => {}); };
  }, [settings.mcpServerEnabled, settings.mcpServerPort]);

  // Initialize Discord RPC when settings load
  useEffect(() => {
    if (settings.discordRpcEnabled !== undefined) {
      window.api.discordSetEnabled(settings.discordRpcEnabled);
    }
  }, [settings.discordRpcEnabled]);

  useEffect(() => {
    const root = document.documentElement;

    if (settings.theme === "auto") {
      const isDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
      root.classList.remove("light", "dark");
      root.classList.add(isDark ? "dark" : "light");
    } else if (settings.theme === "light") {
      root.classList.remove("dark");
      root.classList.add("light");
    } else {
      root.classList.remove("light");
      root.classList.add("dark");
    }

    if (settings.accentColor) {
      root.style.setProperty("--color-primary", settings.accentColor);
    }

    if (settings.compactMode) {
      document.body.classList.add("compact-mode");
    } else {
      document.body.classList.remove("compact-mode");
    }
  }, [settings]);

  // Global handler for external links
  useEffect(() => {
    const handleLinkClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (target.tagName === "A") {
        const href = target.getAttribute("href");
        if (href && (href.startsWith("http://") || href.startsWith("https://"))) {
          e.preventDefault();
          window.api.openExternal(href);
        }
      }
    };

    document.addEventListener("click", handleLinkClick);
    return () => document.removeEventListener("click", handleLinkClick);
  }, []);

  const handleOpenInstance = async (providedPath?: string) => {
    try {
      setError(null);
      setIsLoading(true);

      const instancePath = providedPath || (await window.electron.openDirectory());

      if (!instancePath) {
        setIsLoading(false);
        return;
      }

      // Detect instance
      const result = await window.api.detectInstance(instancePath);

      if (!result.success || !result.instance) {
        setError("Could not detect a valid Minecraft instance in this folder.");
        setIsLoading(false);
        return;
      }

      const instanceInfo = result.instance;
      setCurrentInstance(instanceInfo);
      setLauncherType((result.launcherType || "unknown") as "modrinth" | "curseforge" | "generic" | "packwiz" | "unknown");
      addRecentInstance({
        path: String(instanceInfo.path),
        name: instanceInfo.name,
        lastOpened: Date.now(),
        minecraftVersion: instanceInfo.minecraftVersion,
        loader: instanceInfo.loader
          ? `${instanceInfo.loader.type} ${instanceInfo.loader.version}`.trim()
          : "unknown",
        launcher: result.launcherType,
      });

      // Start tracking sessions
      const sessionId = `session_${Date.now()}`;
      startSession();
      startChangelogSession(sessionId);

      // Update Discord RPC with instance name and loading state
      if (settings.discordRpcEnabled) {
        window.api.discordSetInstance(instanceInfo.name || "Minecraft Instance");
        window.api.discordSetMod("Loading mods...", 0);
      }

      const modsResult = await window.api.scanMods(instanceInfo.modsFolder);

      const modsList = modsResult.success && Array.isArray(modsResult.mods) ? modsResult.mods : [];

      const modsWithConfigs = await associateConfigsWithMods(
        modsList,
        instanceInfo.path,
        instanceInfo.defaultConfigsFolder,
        instanceInfo.serverConfigFolder,
        instanceInfo.configFolder
      );
      setMods(modsWithConfigs);
      // Notify main process for MCP server access
      window.api.mcedNotifyInstanceLoaded?.({ instance: instanceInfo, mods: modsWithConfigs }).catch(() => {});

      // Trigger update check in the background
      updateCheckerService.checkUpdates(modsWithConfigs, instanceInfo.minecraftVersion).catch(() => {});

      // Detect KubeJS and load item registry if present
      const hasKubeJS = modsList.some(
        (mod) => mod.modId === "kubejs" || mod.name?.toLowerCase().includes("kubejs")
      );

      if (hasKubeJS) {
        try {
          await window.api.itemRegistryInitialize(instanceInfo.path, instanceInfo.modsFolder);
          await window.api.fluidRegistryInitialize(instanceInfo.path, instanceInfo.modsFolder);
        } catch (error) {
          console.error("Failed to load KubeJS registries:", error);
        }
      }

      setIsLoading(false);

      // Update Discord RPC - show total mod count (not just mods with configs)
      if (settings.discordRpcEnabled && modsList.length > 0) {
        window.api.discordSetMod(`${modsList.length} mods installed`, modsList.length);
      }

      if (modsWithConfigs.length > 0) {
        const preferCurseForge = settings.curseForgeApiKey ? true : false;
        enrichModsWithIcons(modsWithConfigs, preferCurseForge)
          .then((modsWithIcons) => setMods(modsWithIcons))
          .catch(() => {});
      }
    } catch (error) {
      setError(
        (error as Error)?.message ||
          "Failed to open instance. Please select a valid Minecraft instance folder."
      );
      setIsLoading(false);
    }
  };

  // closing the window with unsaved edits asks first (the main process shows the dialog)
  useEffect(() => {
    if (!hasUnsavedChanges) return;
    const guard = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", guard);
    return () => window.removeEventListener("beforeunload", guard);
  }, [hasUnsavedChanges]);

  const handleCloseInstance = () => {
    if (useAppStore.getState().hasUnsavedChanges && !window.confirm("You have unsaved changes. Close the instance and discard them?")) return;
    useAppStore.getState().setHasUnsavedChanges(false);
    // End tracking sessions
    endSession();

    setCurrentInstance(null);
    setMods([]);
    setError(null);

    // Clear Discord RPC
    if (settings.discordRpcEnabled) {
      window.api.discordClearInstance();
    }
  };

  const handleReloadMods = async () => {
    if (!currentInstance) return;

    try {
      setIsLoading(true);

      const modsResult = await window.api.scanMods(currentInstance.modsFolder);
      const modsList = modsResult.success && Array.isArray(modsResult.mods) ? modsResult.mods : [];

      const modsWithConfigs = await associateConfigsWithMods(
        modsList,
        currentInstance.path,
        currentInstance.defaultConfigsFolder,
        currentInstance.serverConfigFolder,
        currentInstance.configFolder
      );

      setMods(modsWithConfigs);
      setIsLoading(false);

      // Update Discord RPC
      if (settings.discordRpcEnabled && modsList.length > 0) {
        window.api.discordSetMod(`${modsList.length} mods installed`, modsList.length);
      }

      // Enrich with icons
      if (modsWithConfigs.length > 0) {
        const preferCurseForge = settings.curseForgeApiKey ? true : false;
        enrichModsWithIcons(modsWithConfigs, preferCurseForge)
          .then((modsWithIcons) => setMods(modsWithIcons))
          .catch(() => {});
      }
    } catch (error) {
      console.error("Failed to reload mods:", error);
      setIsLoading(false);
    }
  };

  // Set reloadMods in store
  useEffect(() => {
    useAppStore.setState({ reloadMods: handleReloadMods });
  // eslint-disable-next-line react-hooks/exhaustive-deps -- runs when the listed inputs change; the callee is intentionally not a dependency
  }, [currentInstance, settings.discordRpcEnabled, settings.curseForgeApiKey]);

  useKeyboardShortcuts({
    onOpenSettings: () => setShowSettings(true),
    onOpenBackups: () => {
      const backupBtn = document.querySelector('[title="Backup Manager"]') as HTMLButtonElement;
      backupBtn?.click();
    },
    onOpenSearch: () => setShowSearch(true),
    onOpenInstance: () => handleOpenInstance(),
    onCloseInstance: handleCloseInstance,
  });

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "f") {
        e.preventDefault();
        setShowSearch(true);
      }
      if ((e.ctrlKey || e.metaKey) && e.key === "k") {
        e.preventDefault();
        setShowPalette((v) => !v);
      }
      if ((e.ctrlKey || e.metaKey) && e.key === "p") {
        e.preventDefault();
        setShowProfiles((v) => !v);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  useEffect(() => {
    if (mods.length > 0 && currentInstance) {
      const configsByMod = new Map();
      mods.forEach((mod) => {
        if (mod.configFiles && mod.configFiles.length > 0) {
          configsByMod.set(mod.modId, mod.configFiles);
        }
      });
      smartSearchService.indexConfigs(mods, configsByMod);
    }
  }, [mods, currentInstance]);

  const handleLaunchInstance = async (
    instancePath: string,
    launcher?: string,
    mcVersion?: string,
    loaderVersion?: string
  ) => {
    setLaunchingPath(instancePath);
    try {
      const result = await window.api.launchGame(
        instancePath,
        launcher || 'unknown',
        mcVersion || '',
        loaderVersion || '',
        settings.jvmMaxMemory ?? 4096,
        settings.jvmMinMemory ?? 1024
      );
      if (!result.success) {
        showToast(`Launch failed: ${result.error}`, 'error');
      } else {
        showToast('Minecraft is launching…', 'success');
      }
    } catch (e) {
      showToast(`Launch failed: ${String(e)}`, 'error');
    } finally {
      setLaunchingPath(null);
    }
  };

  // Loading overlay (doesn't block window interaction)
  const LoadingOverlay = isLoading ? (
    <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 pointer-events-none animate-fadeIn">
      <div className="bg-card/90 p-10 rounded-lg shadow-lg flex flex-col items-center pointer-events-auto border border-primary/30 animate-slideInRight">
        <Loader2 className="w-20 h-20 text-primary animate-spin mb-6" />
        <p className="text-2xl font-bold text-foreground mb-2">Loading instance...</p>
        <p className="text-sm text-muted-foreground">This may take a moment</p>
      </div>
    </div>
  ) : null;

  // Remote mode: show minimal shell even without an instance
  if (!currentInstance && viewMode === "remote") {
    return (
      <NotificationProvider>
        <div className="flex flex-col h-screen bg-background text-foreground">
          <Header
            onSearchClick={() => setShowSearch(true)}
            onOpenInstance={handleOpenInstance}
            onCloseInstance={handleCloseInstance}
            onStatsClick={() => setShowStats(true)}
            onChangelogClick={() => setShowChangelog(true)}
          />
          <div className="flex flex-1 overflow-hidden">
            <MainPanel />
          </div>
        </div>
        {showSettings && <Settings onClose={() => setShowSettings(false)} />}
        {showPalette && (
          <CommandPalette
            onClose={() => setShowPalette(false)}
            onOpenSettings={() => setShowSettings(true)}
          />
        )}
        {showProfiles && <ProfileManager onClose={() => setShowProfiles(false)} />}
      </NotificationProvider>
    );
  }

  if (!currentInstance) {
    return (
      <>
        {LoadingOverlay}
        {toast && (
          <div className={`fixed top-5 left-1/2 -translate-x-1/2 z-[200] flex items-center gap-3 px-5 py-3 rounded-lg shadow-lg border text-sm font-medium animate-fadeIn transition-all ${
            toast.type === 'success'
              ? 'bg-green-500/20 border-green-500/40 text-green-300'
              : 'bg-red-500/20 border-red-500/40 text-red-300'
          }`}>
            {toast.type === 'success'
              ? <CheckCircle className="w-4 h-4 shrink-0" />
              : <XCircle className="w-4 h-4 shrink-0" />
            }
            {toast.message}
          </div>
        )}
        <div className="flex flex-col items-center justify-center h-screen bg-background text-foreground relative overflow-hidden">
          {/* Animated background elements */}
          <div className="absolute inset-0 overflow-hidden pointer-events-none">
            <div className="absolute top-1/4 left-1/4 w-96 h-96 bg-primary/10 rounded-full blur-3xl animate-pulse"></div>
            <div className="absolute bottom-1/4 right-1/4 w-96 h-96 bg-primary/10 rounded-full blur-3xl animate-pulse" style={{ animationDelay: '1s' }}></div>
          </div>

          {/* Content */}
          <div className="relative z-10 flex flex-col items-center">
            {/* Logo */}
            <div className="mb-6 group">
              <img
                src="./logo.png"
                alt="Minecraft Config Editor Desktop"
                className="w-24 h-24 drop-shadow-2xl transition-transform duration-300 animate-fadeIn"
              />
            </div>

            {/* Title */}
            <h1 className="text-4xl font-bold mb-2 pb-2 text-primary animate-fadeIn">
              Minecraft Config Editor Desktop
            </h1>
            <p className="text-muted-foreground mb-8 text-base animate-fadeIn" style={{ animationDelay: '0.1s' }}>
              Modern config editing for your modpacks
            </p>

            {/* Main Actions */}
            <div className="flex flex-col gap-3 w-80 animate-fadeIn" style={{ animationDelay: '0.2s' }}>
              <button
                onClick={(e) => {
                  e.preventDefault();
                  handleOpenInstance();
                }}
                className="w-full px-6 py-4 bg-primary hover:bg-primary text-white rounded-lg font-bold text-base
                         transition-all duration-200 transform flex items-center justify-center gap-2 shadow-lg hover:shadow-lg group"
              >
                <FolderOpen size={20} className="transition-transform" />
                <span>Open Instance</span>
              </button>

              <button
                onClick={() => setViewMode("remote")}
                className="w-full px-6 py-3 bg-green-600/20 hover:bg-green-600/30 text-green-400 rounded-lg font-semibold text-sm
                         transition-all duration-200 transform flex items-center justify-center gap-2 border border-green-500/30 hover:border-green-500/50"
              >
                <Server size={18} />
                <span>Remote Config</span>
              </button>

              {recentInstances && recentInstances.length > 0 && (
                <div className="mt-4">
                  <h3 className="text-xs font-semibold text-muted-foreground mb-3 px-2 flex items-center gap-2">
                    <div className="w-1 h-3 bg-primary rounded-full"></div>
                    Recent Instances
                  </h3>
                  <div className="space-y-2">
                    {recentInstances.slice(0, 3).map((instance, idx) => {
                      const instancePath = typeof instance === "string" ? instance : instance.path;
                      const instanceName =
                        (typeof instance === "object" && instance.name) ||
                        instancePath.split(/[/\\]/).pop() ||
                        instancePath;
                      return (
                        <div
                          key={idx}
                          className="relative group/card"
                          style={{ animationDelay: `${0.3 + idx * 0.1}s` }}
                        >
                          <button
                            onClick={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              handleOpenInstance(instancePath);
                            }}
                            className="w-full px-4 py-3 bg-card/50 hover:bg-primary/30 rounded-lg text-left
                                     transition-all duration-200 border border-border hover:border-primary/50 group overflow-hidden hover:shadow-lg transform "
                          >
                            <div className="flex items-center justify-between gap-2 pr-8">
                              <div className="font-semibold text-foreground group-hover:text-primary transition-colors text-sm">
                                {instanceName}
                              </div>
                              {typeof instance === "object" && instance.launcher && (
                                <LauncherIcon launcher={instance.launcher} size={18} />
                              )}
                            </div>
                            {typeof instance === "object" &&
                              instance.minecraftVersion &&
                              instance.loader && (
                                <div className="flex items-center gap-2 text-xs mt-1.5">
                                  <span className="px-2 py-0.5 bg-green-500/10 text-green-400 rounded-md text-xs font-semibold border border-green-500/30">
                                    MC {instance.minecraftVersion}
                                  </span>
                                  <span className="px-2 py-0.5 bg-primary/10 text-primary rounded-md text-xs font-semibold border border-primary/30">
                                    {instance.loader}
                                  </span>
                                </div>
                              )}
                            <div className="text-xs text-muted-foreground truncate mt-1.5 font-mono opacity-70">
                              {instancePath}
                            </div>
                          </button>
                          {/* Play button overlay */}
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              if (launchingPath) return;
                              // loader is stored as "forge 47.4.1" — pass only the version part
                              const loaderStr = typeof instance === "object" ? instance.loader : undefined;
                              const loaderVersion = loaderStr ? loaderStr.split(' ').slice(1).join(' ') || loaderStr : undefined;
                              handleLaunchInstance(
                                instancePath,
                                typeof instance === "object" ? instance.launcher : undefined,
                                typeof instance === "object" ? instance.minecraftVersion : undefined,
                                loaderVersion
                              );
                            }}
                            disabled={!!launchingPath}
                            className="absolute top-1/2 right-3 -translate-y-1/2 p-1.5 bg-green-500/20 hover:bg-green-500/40 text-green-400 rounded-lg opacity-0 group-hover/card:opacity-100 transition-all border border-green-500/30 disabled:opacity-50 disabled:cursor-not-allowed"
                            title={launchingPath === instancePath ? "Launching…" : "Launch Minecraft"}
                          >
                            {launchingPath === instancePath
                              ? <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              : <Play className="w-3.5 h-3.5" />
                            }
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Recently Changed Settings */}
          {(() => {
            interface CC { key: string; originalValue: unknown; currentValue: unknown; isModified: boolean; modifiedAt?: Date; }
            const recentChanges = (Array.from(changes.entries()) as [string, CC][])
              .filter(([, c]) => c.isModified && c.modifiedAt)
              .sort((a, b) => new Date(b[1].modifiedAt as Date).getTime() - new Date(a[1].modifiedAt as Date).getTime())
              .slice(0, 5);
            if (recentChanges.length === 0) return null;
            return (
              <div className="mt-6 w-full max-w-sm animate-fadeIn" style={{ animationDelay: '0.4s' }}>
                <h3 className="text-xs font-semibold text-muted-foreground mb-2 px-2 flex items-center gap-2">
                  <Clock className="w-3 h-3 text-orange-400" />
                  Recently Changed
                </h3>
                <div className="space-y-1">
                  {recentChanges.map(([key, change]: [string, CC]) => {
                    const [modId, ...keyParts] = key.split(":");
                    const settingKey = keyParts.join(":").split(".").pop() || keyParts.join(":");
                    return (
                      <div key={key} className="flex items-center justify-between px-3 py-2 bg-card/40 rounded-lg border border-orange-500/10 text-xs gap-3">
                        <div className="flex flex-col min-w-0">
                          <span className="font-mono text-orange-300 truncate">{settingKey}</span>
                          <span className="text-muted-foreground/60 truncate">{modId}</span>
                        </div>
                        <span className="text-muted-foreground/70 shrink-0 font-mono">
                          {String(change.currentValue).substring(0, 12)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })()}

          {/* Settings Button */}
          <button
            onClick={() => setShowSettings(true)}
            className="absolute top-4 right-4 p-3 rounded-lg bg-card/50 hover:bg-card/80 border border-border
                     hover:border-primary/50 transition-all duration-200 group shadow-lg transform "
            title="Settings (Ctrl+,)"
          >
            <SettingsIcon size={20} className="group-hover:rotate-90 transition-transform duration-300" />
          </button>
        </div>

        {showSettings && <Settings onClose={() => setShowSettings(false)} />}
        {showPalette && (
          <CommandPalette
            onClose={() => setShowPalette(false)}
            onOpenSettings={() => setShowSettings(true)}
          />
        )}
        {showProfiles && <ProfileManager onClose={() => setShowProfiles(false)} />}
      </>
    );
  }

  return (
    <NotificationProvider>
      <>
        {LoadingOverlay}
        <div className="flex flex-col h-screen bg-background text-foreground">
          <Header
            onSearchClick={() => setShowSearch(true)}
            onOpenInstance={handleOpenInstance}
            onCloseInstance={handleCloseInstance}
            onStatsClick={() => setShowStats(true)}
            onChangelogClick={() => setShowChangelog(true)}
          />
          {showSearch && (
            <SmartSearch
              isOpen={showSearch}
              onClose={() => setShowSearch(false)}
              onSelect={(target) => {
                const mod = mods.find((m) => m.modId === target.modId);
                if (!mod) return;
                requestGoto(target);
                setSelectedMod(mod);
                setViewMode("mods");
              }}
            />
          )}
          <div className="flex flex-1 overflow-hidden">
            <Sidebar />
            <MainPanel />
          </div>
          <StatusBar />
        </div>
        {showStats && <StatsModal onClose={() => setShowStats(false)} />}
        {showChangelog && <ChangelogViewer onClose={() => setShowChangelog(false)} />}
        <UpdateNotification />
        {showSettings && <Settings onClose={() => setShowSettings(false)} />}
        {showPalette && (
          <CommandPalette
            onClose={() => setShowPalette(false)}
            onOpenSettings={() => setShowSettings(true)}
          />
        )}
        {showProfiles && <ProfileManager onClose={() => setShowProfiles(false)} />}
        {/* useKeyboardShortcuts() - temporarily disabled due to hooks order issue */}
      </>
    </NotificationProvider>
  );
}

export default App;
