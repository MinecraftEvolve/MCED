import { checkSyntax } from "../../../shared/syntaxCheck";
import { monacoLanguageFor } from "../../../shared/configFormats";
import { useEffect,useRef,useState } from "react";
import { Settings,FileText,RotateCcw,BookmarkPlus,BookOpen,Search,ChevronRight,ChevronDown,X,Undo2,Redo2,ClipboardCheck,Keyboard,History,Copy,Lightbulb,GitCompare,FolderOpen,ChevronsDownUp,ChevronsUpDown } from "lucide-react";
import Editor, { DiffEditor } from "@monaco-editor/react";
import { ConfigFile,ConfigSetting } from "@/types/config.types";
import { configService, findBundled } from "@/services/ConfigService";
import { useAppStore } from "@/store";
import { useStatsStore } from "@/store/statsStore";
import { useChangelogStore } from "@/store/changelogStore";
import { useChangeTrackingStore } from "@/store/changeTrackingStore";
import { useSettingsStore } from "@/store/settingsStore";
import { SettingWrapper } from "./SettingWrapper";
import { ReviewDialog } from "./ReviewDialog";
import { ShortcutsHelp } from "../ShortcutsHelp";
import { EditHistory } from "./history";
import { dirtyPaths, pendingChanges } from "./saveReview";
import { getPins, initPins, togglePin } from "@/services/pins";
import {
  parseRecommendations,
  recommendationsPath,
  RecommendationMap,
  serializeRecommendations,
  suggestionsFor,
  Suggestion,
  upsertRecommendations,
} from "@/services/recommendations";
import { validateSetting } from "@/services/validate";
import { consumeGoto } from "@/services/gotoSetting";
import { notifyInfo, notifySuccess, notifyWarning } from "@/utils/notify";
import { changesReport, filterSettings, isModified, SettingFilter } from "./settingFilter";
import "./ConfigEditor.css";

interface ConfigEditorProps {
  modId: string;
  instancePath: string;
  viewMode?: "visual" | "raw";
  onViewModeChange?: (mode: "visual" | "raw") => void;
}

export function ConfigEditor({
  modId,
  instancePath,
  viewMode,
  onViewModeChange,
}: ConfigEditorProps) {
  const [configs, setConfigs] = useState<ConfigFile[]>([]);
  const [originalConfigs, setOriginalConfigs] = useState<ConfigFile[]>([]);
  const [selectedConfig, setSelectedConfig] = useState<ConfigFile | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [, setIsSaving] = useState(false);
  const [internalViewMode, setInternalViewMode] = useState<"visual" | "raw">("visual");
  const [rawContent, setRawContent] = useState<string>("");
  const [showPresetMenu, setShowPresetMenu] = useState(false);
  const [presets, setPresets] = useState<Array<{ name: string; settings: Record<string, unknown> }>>([]);

  const presetsKey = `mced-presets-${modId}`;

  const loadPresets = () => {
    try {
      const saved = localStorage.getItem(presetsKey);
      if (saved) setPresets(JSON.parse(saved));
    } catch {}
  };

  const savePreset = () => {
    if (!selectedConfig) return;
    const name = prompt("Preset name:");
    if (!name) return;
    const settingsMap: Record<string, unknown> = {};
    selectedConfig.settings.forEach((s) => { settingsMap[s.key] = s.value; });
    const updated = [...presets.filter((p) => p.name !== name), { name, settings: settingsMap }];
    setPresets(updated);
    localStorage.setItem(presetsKey, JSON.stringify(updated));
  };

  const applyPreset = (preset: { name: string; settings: Record<string, unknown> }) => {
    if (!selectedConfig) return;
    const updatedSettings = selectedConfig.settings.map((s) =>
      preset.settings[s.key] !== undefined ? { ...s, value: preset.settings[s.key] } : s
    );
    const updatedConfig = { ...selectedConfig, settings: updatedSettings };
    setSelectedConfig(updatedConfig);
    setConfigs(configs.map((c) => (c.path === updatedConfig.path ? updatedConfig : c)));
    setHasUnsavedChanges(true);
    setShowPresetMenu(false);
  };

  const handleResetToDefaults = () => {
    if (!selectedConfig) return;
    if (!confirm(`Reset all settings in "${selectedConfig.name}" to defaults?`)) return;
    const updatedSettings = selectedConfig.settings.map((s) => ({
      ...s,
      value: s.defaultValue !== undefined ? s.defaultValue : s.value,
    }));
    const updatedConfig = { ...selectedConfig, settings: updatedSettings };
    setSelectedConfig(updatedConfig);
    setConfigs(configs.map((c) => (c.path === updatedConfig.path ? updatedConfig : c)));
    setHasUnsavedChanges(true);
  };

  const requestedViewMode = viewMode ?? internalViewMode;
  // Files without form controls (xml, mcmeta, zs, ...) always open in the text editor.
  const currentViewMode = selectedConfig?.format === "raw" ? "raw" : requestedViewMode;

  const handleViewModeToggle = (mode: "visual" | "raw") => {
    if (onViewModeChange) {
      onViewModeChange(mode);
    } else {
      setInternalViewMode(mode);
    }
    if (mode === "raw" && selectedConfig) {
      loadRawContent(selectedConfig.path);
    }
  };

  const { setHasUnsavedChanges, mods, selectedMod, currentInstance } = useAppStore();
  const { recordEdit } = useStatsStore();
  const { logChange } = useChangelogStore();
  const { trackChange } = useChangeTrackingStore();
  const { settings } = useSettingsStore();

  // Handler to update Discord RPC when config changes
  const handleConfigSelect = async (config: ConfigFile) => {
    setSelectedConfig(config);

    // Load raw content when switching configs in raw mode
    if (currentViewMode === "raw" || config.format === "raw") {
      await loadRawContent(config.path);
    }

    // Update Discord RPC with config file name
    if (settings.discordRpcEnabled && selectedMod) {
      window.api.discordSetMod(selectedMod.name, mods.length, config.name);
    }
  };

  const loadRawContent = async (configPath: string) => {
    try {
      const result = await window.api.readFile(configPath);
      if (result.success && result.content) {
        setRawContent(result.content);
      }
    } catch (error) {
      console.error("Failed to load raw content:", error);
    }
  };

  const handleRawContentChange = (value: string | undefined) => {
    if (value !== undefined) {
      setRawContent(value);
      setHasUnsavedChanges(true);
    }
  };

  // Monaco's Ctrl+S command is registered once on mount, so it must not close over state.
  const selectedConfigRef = useRef<ConfigFile | null>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<SettingFilter>("all");
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const searchRef = useRef<HTMLInputElement>(null);
  const gotoQueryRef = useRef<string | null>(null);
  const configsRef = useRef<ConfigFile[]>([]);
  const historyRef = useRef(new EditHistory());
  const [, bumpHistory] = useState(0); // re-render so the undo/redo buttons update
  const [showReview, setShowReview] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [pins, setPins] = useState<Set<string>>(new Set());
  const [recMap, setRecMap] = useState<RecommendationMap>({});
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [bundled, setBundled] = useState<{ relativePath: string; content: string }[]>([]);
  const [diffSource, setDiffSource] = useState<null | "default" | "backup">(null);
  const [backupText, setBackupText] = useState<string | null>(null);
  configsRef.current = configs;
  const diskRef = useRef<Map<string, string>>(new Map()); // what each file looked like when we last read/wrote it
  const [hasBak, setHasBak] = useState(false);
  const bakPath = selectedConfig ? `${selectedConfig.path}.bak` : null;

  // new file => fresh search; "/" focuses the search box (Ctrl+F is the global search)
  useEffect(() => {
    setQuery(gotoQueryRef.current ?? "");
    gotoQueryRef.current = null;
    setFilter("all");
  // eslint-disable-next-line react-hooks/exhaustive-deps -- runs when the listed inputs change; the callee is intentionally not a dependency
  }, [selectedConfig?.path]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      const typing = t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable;
      if (e.key === "/" && !typing && !e.ctrlKey && !e.metaKey && searchRef.current) {
        e.preventDefault();
        searchRef.current.focus();
        searchRef.current.select();
      } else if (e.key === "?" && !typing) {
        setShowHelp(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  useEffect(() => {
    let cancelled = false;
    initPins(instancePath).then(() => !cancelled && setPins(getPins(modId)));
    window.api.readFile(recommendationsPath(instancePath)).then((res) => {
      if (cancelled) return;
      try {
        setRecMap(res.success && res.content ? parseRecommendations(res.content) : {});
      } catch {
        setRecMap({});
      }
    });
    return () => {
      cancelled = true;
    };
  }, [modId, instancePath]);

  const suggestions = suggestionsFor(configs, recMap[modId]);

  const applySuggestion = (s: Suggestion) => {
    historyRef.current.push({ path: s.path, key: s.key, before: s.current, after: s.value });
    bumpHistory((n) => n + 1);
    applyValue(s.path, s.key, s.value);
    setHasUnsavedChanges(true);
  };

  /** Turn the current file's changes from default into shared recommendations for this pack. */
  const saveAsRecommendations = async () => {
    if (!selectedConfig) return;
    const items = selectedConfig.settings
      .filter((st) => isModified(st))
      .map((st) => ({ file: selectedConfig.name, key: st.key, value: st.value }));
    if (items.length === 0) return;
    const next = upsertRecommendations(recMap, modId, items);
    const res = await window.api.writeFile(recommendationsPath(instancePath), serializeRecommendations(next));
    if (res.success) {
      setRecMap(next);
      notifySuccess("Saved", `${items.length} setting(s) saved as recommendations in .mced/recommendations.json`);
    } else {
      notifyWarning("Not saved", "Could not write .mced/recommendations.json");
    }
  };
  selectedConfigRef.current = selectedConfig;

  /** Warn (not block) when raw text has a syntax error, so a broken config never gets saved by accident. */
  const confirmSyntax = (fileName: string, content: string): boolean => {
    const err = checkSyntax(fileName, content);
    return !err || window.confirm(`${fileName} has a syntax error:\n\n${err}\n\nSave anyway?`);
  };

  useEffect(() => {
    loadConfigs();
    loadPresets();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- runs when the listed inputs change; the callee is intentionally not a dependency
  }, [modId, instancePath]);

  useEffect(() => {
    const handleSaveAll = () => {
      handleSave();
    };

    const handleDiscard = () => {
      if (originalConfigs.length > 0) {
        setConfigs(JSON.parse(JSON.stringify(originalConfigs)));
        if (selectedConfig) {
          const restoredConfig = originalConfigs.find((c) => c.path === selectedConfig.path);
          if (restoredConfig) {
            setSelectedConfig(JSON.parse(JSON.stringify(restoredConfig)));
          }
        }
      }
      setHasUnsavedChanges(false);
    };

    window.addEventListener("save-all-configs", handleSaveAll);
    window.addEventListener("discard-all-changes", handleDiscard);
    return () => {
      window.removeEventListener("save-all-configs", handleSaveAll);
      window.removeEventListener("discard-all-changes", handleDiscard);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- runs when the listed inputs change; the callee is intentionally not a dependency
  }, [originalConfigs, selectedConfig]);

  const loadConfigs = async () => {
    setIsLoading(true);
    try {
      const defaultConfigsFolder = `${instancePath}/defaultconfigs`;
      const serverConfigFolder = await window.api.getServerConfigFolder(instancePath);

      let loadedConfigs: ConfigFile[];
      if (modId === "__server_files__") {
        loadedConfigs = await configService.loadServerFiles(instancePath);
      } else {
        const realIds = mods.map((m) => m.modId).filter((id) => !id.startsWith("__"));
        const { byMod, other } = await configService.loadInstanceConfigs(instancePath, realIds, {
          configFolder: currentInstance?.configFolder,
          defaultConfigsFolder,
          serverConfigFolder: serverConfigFolder || undefined,
        });
        loadedConfigs = modId === "__other_configs__" ? other : (byMod.get(modId) ?? []);
      }
      setBundled([]);
      if (selectedMod?.jarPath && !modId.startsWith("__")) {
        try {
          const res = await window.api.getConfigHints(selectedMod.jarPath, selectedMod.modId);
          if (res?.success) {
            await configService.applyJarInfo(loadedConfigs, res);
            setBundled(res.bundled ?? []);
          }
        } catch {
          /* hints are optional */
        }
      }
      diskRef.current = new Map(loadedConfigs.map((c) => [c.path, c.rawContent ?? ""]));
      historyRef.current.clear();
      bumpHistory((n) => n + 1);
      setConfigs(loadedConfigs);
      setOriginalConfigs(JSON.parse(JSON.stringify(loadedConfigs)));
      if (loadedConfigs.length > 0) {
        const goto = consumeGoto(modId);
        const firstConfig =
          (goto && loadedConfigs.find((c) => c.name === goto.configName)) || loadedConfigs[0];
        if (goto) {
          const q = goto.key.split(".").pop() ?? goto.key;
          if (firstConfig.path === selectedConfigRef.current?.path) setQuery(q);
          else gotoQueryRef.current = q;
        }
        setSelectedConfig(firstConfig);

        // Update Discord RPC with first config file
        if (settings.discordRpcEnabled && selectedMod) {
          window.api.discordSetMod(selectedMod.name, mods.length, firstConfig.name);
        }
      }
    } catch (error) {
      console.error("Failed to load configs:", error);
    } finally {
      setIsLoading(false);
    }
  };

  const handleSettingChange = (settingKey: string, newValue: unknown) => {
    if (!selectedConfig || !selectedMod) return;

    const setting = selectedConfig.settings.find((s) => s.key === settingKey);
    const oldValue = setting?.value;

    // Track the change
    if (oldValue !== undefined) {
      const modName = selectedMod.name;
      const configFile = selectedConfig.name;
      const valueType = typeof newValue;

      // Record in all tracking systems
      trackChange(modId, settingKey, oldValue, newValue);
      recordEdit(modId, modName, settingKey);
      logChange(modId, modName, settingKey, configFile, oldValue, newValue, valueType);
    }

    if (oldValue !== undefined) {
      historyRef.current.push({ path: selectedConfig.path, key: settingKey, before: oldValue, after: newValue });
      bumpHistory((n) => n + 1);
    }
    applyValue(selectedConfig.path, settingKey, newValue);
    setHasUnsavedChanges(true);

    const autoSave = useAppStore.getState().settings.autoSave;
    if (autoSave) {
      setTimeout(() => handleSave(), 500);
    }
  };

  // The game, a launcher or another tool may change a file while MCED is open: check when the window regains focus.
  useEffect(() => {
    const onFocus = async () => {
      const cfg = selectedConfigRef.current;
      if (!cfg || !diskRef.current.has(cfg.path)) return;
      const res = await window.api.readFile(cfg.path);
      if (!res.success || typeof res.content !== "string" || res.content === diskRef.current.get(cfg.path)) return;
      if (useAppStore.getState().hasUnsavedChanges) {
        diskRef.current.set(cfg.path, res.content); // warn once per external change
        notifyWarning("File changed on disk", `${cfg.name} was modified outside MCED. Saving will overwrite those changes.`, 8000);
      } else {
        notifyInfo("Reloaded", `${cfg.name} changed on disk, so MCED refreshed it.`);
        await loadConfigs();
      }
    };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  });

  useEffect(() => {
    let cancelled = false;
    if (!bakPath) return;
    window.api.fileExists(bakPath).then((ok) => !cancelled && setHasBak(!!ok));
    return () => {
      cancelled = true;
    };
  }, [bakPath, isLoading]);

  useEffect(() => {
    let cancelled = false;
    setBackupText(null);
    if (!bakPath || !hasBak || diffSource !== "backup") return;
    window.api.readFile(bakPath).then((r) => !cancelled && setBackupText(r.success && typeof r.content === "string" ? r.content : null));
    return () => {
      cancelled = true;
    };
  }, [bakPath, hasBak, diffSource]);

  const restoreBackup = async () => {
    if (!selectedConfig) return;
    if (!window.confirm(`Replace ${selectedConfig.name} with its backup (${selectedConfig.name}.bak)? Your current file will be overwritten.`)) return;
    const bak = await window.api.readFile(`${selectedConfig.path}.bak`);
    if (!bak.success || typeof bak.content !== "string") {
      notifyWarning("Restore failed", "The backup could not be read.");
      return;
    }
    const res = await window.api.writeFile(selectedConfig.path, bak.content);
    if (res.success) {
      setHasUnsavedChanges(false);
      await loadConfigs();
      notifySuccess("Restored", `${selectedConfig.name} restored from backup`);
    }
  };

  /** Set one value in state (no history entry); also selects the file it belongs to. */
  const applyValue = (path: string, key: string, value: unknown) => {
    const withValue = (c: ConfigFile): ConfigFile => ({
      ...c,
      settings: c.settings.map((s) => (s.key === key ? { ...s, value: value as ConfigSetting["value"] } : s)),
    });
    const next = configsRef.current.map((c) => (c.path === path ? withValue(c) : c));
    configsRef.current = next;
    setConfigs(next);
    const target = next.find((c) => c.path === path);
    if (target) setSelectedConfig(target);
  };

  const doUndo = () => {
    const e = historyRef.current.undo();
    if (!e) return;
    applyValue(e.path, e.key, e.before);
    setHasUnsavedChanges(true);
    bumpHistory((n) => n + 1);
  };
  const doRedo = () => {
    const e = historyRef.current.redo();
    if (!e) return;
    applyValue(e.path, e.key, e.after);
    setHasUnsavedChanges(true);
    bumpHistory((n) => n + 1);
  };
  useEffect(() => {
    // Ctrl+Z / Ctrl+Y arrive as events from the global shortcut hook (it ignores text fields on purpose)
    window.addEventListener("mced:undo", doUndo);
    window.addEventListener("mced:redo", doRedo);
    return () => {
      window.removeEventListener("mced:undo", doUndo);
      window.removeEventListener("mced:redo", doRedo);
    };
  });

  const handleAddComment = (settingKey: string, text: string) => {
    if (!selectedConfig) return;

    const updatedSettings = selectedConfig.settings.map((setting) => {
      if (setting.key === settingKey) {
        const newComment = {
          id: Date.now().toString(),
          text,
          timestamp: new Date().toISOString(),
        };
        return {
          ...setting,
          userComments: [...(setting.userComments || []), newComment],
        };
      }
      return setting;
    });

    const updatedConfig = { ...selectedConfig, settings: updatedSettings };
    setSelectedConfig(updatedConfig);
    setConfigs(configs.map((c) => (c.path === updatedConfig.path ? updatedConfig : c)));
    setHasUnsavedChanges(true);
  };

  const handleDeleteComment = (settingKey: string, commentId: string) => {
    if (!selectedConfig) return;

    const updatedSettings = selectedConfig.settings.map((setting) => {
      if (setting.key === settingKey) {
        return {
          ...setting,
          userComments: (setting.userComments || []).filter((c) => c.id !== commentId),
        };
      }
      return setting;
    });

    const updatedConfig = { ...selectedConfig, settings: updatedSettings };
    setSelectedConfig(updatedConfig);
    setConfigs(configs.map((c) => (c.path === updatedConfig.path ? updatedConfig : c)));
    setHasUnsavedChanges(true);
  };

  const handleSave = async () => {
    if (!selectedConfig) return;

    setIsSaving(true);
    try {
      const current = configsRef.current;
      const dirty = dirtyPaths(originalConfigs, current);
      // the selected file is always written (raw edits / notes may not show up in the diff)
      dirty.add(selectedConfig.path);
      let allOk = true;
      for (const cfg of current) {
        if (!dirty.has(cfg.path)) continue;
        if (!(await configService.saveConfig(cfg))) allOk = false;
        else {
          const fresh = await window.api.readFile(cfg.path);
          if (fresh.success && typeof fresh.content === "string") diskRef.current.set(cfg.path, fresh.content);
        }
      }
      if (allOk) {
        setOriginalConfigs(JSON.parse(JSON.stringify(current)));
        setHasUnsavedChanges(false);
        setHasBak(true);
        // keep the mod list (and with it the global search index) in step with what is on disk now
        useAppStore.setState((st) => ({
          mods: st.mods.map((m) =>
            m.modId === modId ? ({ ...m, configFiles: JSON.parse(JSON.stringify(current)) } as typeof m) : m
          ),
        }));
      } else {
        notifyWarning("Save incomplete", "Some files could not be written. Your edits are still open.");
      }
    } catch (error) {
      console.error("Failed to save config:", error);
    } finally {
      setIsSaving(false);
    }
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-full">
        <div className="text-center">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary mx-auto mb-4"></div>
          <p className="text-muted-foreground">Loading configs...</p>
        </div>
      </div>
    );
  }

  if (configs.length === 0) {
    return (
      <div className="flex items-center justify-center h-full">
        <div className="text-center">
          <FileText className="text-muted-foreground/50 mx-auto mb-4" size={64} />
          <p className="text-muted-foreground">No config files found for this mod</p>
        </div>
      </div>
    );
  }

  const groupSettingsByCategory = (settings: ConfigSetting[]) => {
    const grouped: Record<string, ConfigSetting[]> = {};
    settings.forEach((setting) => {
      const category = setting.category || "General";
      if (!grouped[category]) {
        grouped[category] = [];
      }
      grouped[category].push(setting);
    });
    return grouped;
  };

  const originalSettings = originalConfigs.find((c) => c.path === selectedConfig?.path)?.settings;
  const visibleSettings = selectedConfig
    ? filterSettings(selectedConfig.settings, query, filter, originalSettings, pins)
    : [];
  const groupedSettings = groupSettingsByCategory(visibleSettings);
  const defaultText = selectedConfig ? findBundled(bundled, selectedConfig.name)?.content : undefined;
  const baselineText = diffSource === "backup" ? (backupText ?? undefined) : diffSource === "default" ? defaultText : undefined;
  const monacoOptions = {
    minimap: { enabled: false },
    fontSize: 14,
    lineNumbers: "on" as const,
    scrollBeyondLastLine: false,
    wordWrap: "on" as const,
    automaticLayout: true,
  };

  const saveRaw = async (value: string) => {
    const target = selectedConfigRef.current;
    if (!target) return;
    if (!confirmSyntax(target.name, value)) return;
    setIsSaving(true);
    try {
      const result = await window.api.writeFile(target.path, value);
      if (result.success) {
        await loadConfigs();
        setHasUnsavedChanges(false);
      }
    } catch (error) {
      console.error("Failed to save raw content:", error);
    } finally {
      setIsSaving(false);
    }
  };

  const modifiedCount = selectedConfig ? selectedConfig.settings.filter(isModified).length : 0;
  const unsavedCount = selectedConfig
    ? filterSettings(selectedConfig.settings, "", "unsaved", originalSettings).length
    : 0;
  const pinnedCount = selectedConfig ? selectedConfig.settings.filter((s) => pins.has(s.key)).length : 0;
  const problemCount = selectedConfig ? selectedConfig.settings.filter((s) => validateSetting(s).length > 0).length : 0;
  const pending = pendingChanges(originalConfigs, configs);
  const resetSection = (list: ConfigSetting[]) => {
    for (const st of list) if (isModified(st)) handleSettingChange(st.key, st.defaultValue);
  };
  const toggleCategory = (c: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      next.has(c) ? next.delete(c) : next.add(c);
      return next;
    });

  return (
    <div className="flex flex-col h-full bg-background">
      {/* Config Tabs with View Mode Toggle */}
      <div className="flex items-center border-b border-border bg-muted/30">
        {configs.length > 1 && (
          <div className="flex flex-1 overflow-x-auto scrollbar-thin">
            {configs.map((config) => (
              <button
                key={config.path}
                onClick={() => handleConfigSelect(config)}
                className={`px-4 py-2 text-sm font-medium transition-colors flex items-center gap-2 whitespace-nowrap ${
                  selectedConfig?.path === config.path
                    ? "bg-background text-foreground border-b-2 border-primary"
                    : "text-muted-foreground hover:text-foreground hover:bg-muted/50"
                }`}
              >
                <span>{config.name}</span>
              </button>
            ))}
          </div>
        )}

        {/* View Mode Toggle + Actions - Right Side */}
        {selectedConfig && (
          <div className="flex items-center gap-2 px-4 py-1.5 flex-shrink-0">
            {/* Reset to Defaults */}
            <button
              onClick={handleResetToDefaults}
              className="px-2 py-1 text-xs font-medium rounded transition-colors text-muted-foreground hover:text-orange-400 hover:bg-orange-500/10"
              title="Reset all settings to default values"
            >
              <RotateCcw size={13} className="inline mr-1" />
              Reset
            </button>

            {/* Presets */}
            <div className="relative">
              <button
                onClick={() => { setShowPresetMenu(!showPresetMenu); loadPresets(); }}
                className="px-2 py-1 text-xs font-medium rounded transition-colors text-muted-foreground hover:text-primary hover:bg-primary/10"
                title="Manage config presets"
              >
                <BookOpen size={13} className="inline mr-1" />
                Presets
              </button>
              {showPresetMenu && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setShowPresetMenu(false)} />
                  <div className="absolute right-0 top-full mt-1 w-48 bg-card border border-border rounded-lg shadow-lg z-50 py-1">
                    <button
                      onClick={savePreset}
                      className="w-full px-3 py-2 text-xs text-left hover:bg-primary/10 flex items-center gap-2 text-primary"
                    >
                      <BookmarkPlus size={12} /> Save current as preset
                    </button>
                    {presets.length > 0 && (
                      <>
                        <div className="h-px bg-primary/10 my-1" />
                        {presets.map((p) => (
                          <button
                            key={p.name}
                            onClick={() => applyPreset(p)}
                            className="w-full px-3 py-2 text-xs text-left hover:bg-primary/10 truncate"
                          >
                            {p.name}
                          </button>
                        ))}
                      </>
                    )}
                  </div>
                </>
              )}
            </div>

            <div className="w-px h-4 bg-primary/20" />

            <button
              onClick={() => handleViewModeToggle("visual")}
              className={`px-3 py-1 text-xs font-medium rounded transition-colors ${
                currentViewMode === "visual"
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground hover:bg-muted"
              }`}
              title="Visual Editor"
            >
              <Settings size={14} className="inline mr-1" />
              Visual
            </button>
            <button
              onClick={() => handleViewModeToggle("raw")}
              className={`px-3 py-1 text-xs font-medium rounded transition-colors ${
                currentViewMode === "raw"
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground hover:bg-muted"
              }`}
              title="Raw Editor (Monaco)"
            >
              <FileText size={14} className="inline mr-1" />
              Raw
            </button>
          </div>
        )}
      </div>

      {/* Content Area */}
      {selectedConfig && currentViewMode === "visual" && (
        <div className="flex-1 flex flex-col min-h-0">
          {/* Search + filters */}
          <div className="flex flex-wrap items-center gap-2 px-6 pt-4 pb-2 border-b border-border">
            <div className="relative flex-1 min-w-[200px] max-w-md">
              <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <input
                ref={searchRef}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => e.key === "Escape" && setQuery("")}
                placeholder="Search settings (name, description, value)…"
                className="w-full pl-8 pr-8 py-1.5 text-sm rounded-md bg-muted/40 border border-border focus:outline-none focus:border-primary"
              />
              {query && (
                <button
                  onClick={() => setQuery("")}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  title="Clear search"
                >
                  <X size={14} />
                </button>
              )}
            </div>
            {([
              ["all", "All", selectedConfig.settings.length],
              ["modified", "Changed", modifiedCount],
              ["unsaved", "Unsaved", unsavedCount],
              ["pinned", "Pinned", pinnedCount],
              ["problems", "Problems", problemCount],
            ] as [SettingFilter, string, number][]).map(([id, label, count]) => (
              <button
                key={id}
                onClick={() => setFilter(id)}
                className={`px-2.5 py-1 text-xs rounded-full border transition-colors ${
                  filter === id
                    ? "bg-primary text-primary-foreground border-primary"
                    : "text-muted-foreground border-border hover:text-foreground hover:bg-muted"
                }`}
              >
                {label} <span className="opacity-70">{count}</span>
              </button>
            ))}
            <button
              onClick={doUndo}
              disabled={!historyRef.current.canUndo}
              className="p-1.5 rounded text-muted-foreground hover:text-foreground hover:bg-muted disabled:opacity-30 disabled:pointer-events-none"
              title="Undo (Ctrl+Z)"
            >
              <Undo2 size={14} />
            </button>
            <button
              onClick={doRedo}
              disabled={!historyRef.current.canRedo}
              className="p-1.5 rounded text-muted-foreground hover:text-foreground hover:bg-muted disabled:opacity-30 disabled:pointer-events-none"
              title="Redo (Ctrl+Shift+Z)"
            >
              <Redo2 size={14} />
            </button>
            <button
              onClick={() => setShowReview(true)}
              disabled={pending.length === 0}
              className="px-2.5 py-1 text-xs rounded-full border border-primary/40 text-primary hover:bg-primary/10 disabled:opacity-40 disabled:pointer-events-none inline-flex items-center gap-1"
              title="See exactly what will be written, then save"
            >
              <ClipboardCheck size={13} /> Review & save
            </button>
            {hasBak && (
              <button
                onClick={restoreBackup}
                className="p-1.5 rounded text-muted-foreground hover:text-foreground hover:bg-muted"
                title="Restore this file from its .bak backup (the version from before your first save)"
              >
                <History size={14} />
              </button>
            )}
            <button
              onClick={() => setCollapsed(collapsed.size ? new Set() : new Set(Object.keys(groupedSettings)))}
              className="p-1.5 rounded text-muted-foreground hover:text-foreground hover:bg-muted"
              title={collapsed.size ? "Expand all sections" : "Collapse all sections"}
            >
              {collapsed.size ? <ChevronsUpDown size={14} /> : <ChevronsDownUp size={14} />}
            </button>
            <button
              onClick={() => window.api.showInFolder(selectedConfig.path)}
              className="p-1.5 rounded text-muted-foreground hover:text-foreground hover:bg-muted"
              title="Show this file in your file manager"
            >
              <FolderOpen size={14} />
            </button>
            <button
              onClick={saveAsRecommendations}
              disabled={modifiedCount === 0}
              className="p-1.5 rounded text-muted-foreground hover:text-foreground hover:bg-muted disabled:opacity-30 disabled:pointer-events-none"
              title="Save this file's changed settings as recommendations for the pack (.mced/recommendations.json, shared with your team)"
            >
              <Lightbulb size={14} />
            </button>
            <button
              onClick={() => setShowHelp(true)}
              className="p-1.5 rounded text-muted-foreground hover:text-foreground hover:bg-muted"
              title="Keyboard shortcuts (?)"
            >
              <Keyboard size={14} />
            </button>
            <button
              onClick={async () => {
                const md = changesReport(selectedConfig.name, selectedConfig.settings, selectedMod?.name);
                try {
                  await navigator.clipboard.writeText(md);
                  notifySuccess("Copied", "Changed settings copied as Markdown");
                } catch {
                  notifyWarning("Copy failed", "Clipboard is not available");
                }
              }}
              disabled={modifiedCount === 0}
              className="p-1.5 rounded text-muted-foreground hover:text-foreground hover:bg-muted disabled:opacity-30 disabled:pointer-events-none"
              title="Copy changes: puts every setting that differs from its default on the clipboard as a Markdown table"
            >
              <Copy size={14} />
            </button>
            <span className="text-xs text-muted-foreground ml-auto">
              {visibleSettings.length} of {selectedConfig.settings.length} shown
            </span>
          </div>

          {suggestions.length > 0 && (
            <div className="border-b border-border bg-muted/40 px-6 py-2 text-xs">
              <div className="flex items-center gap-3">
                <Lightbulb size={14} className="text-primary" />
                <span>
                  {suggestions.length} recommended change{suggestions.length === 1 ? "" : "s"} for this mod in your pack
                </span>
                <button onClick={() => setShowSuggestions((v) => !v)} className="text-primary hover:underline">
                  {showSuggestions ? "Hide" : "Show"}
                </button>
                <button
                  onClick={() => suggestions.forEach(applySuggestion)}
                  className="ml-auto rounded bg-primary px-2.5 py-1 font-medium text-primary-foreground"
                >
                  Apply all
                </button>
              </div>
              {showSuggestions && (
                <ul className="mt-2 space-y-1">
                  {suggestions.map((sg) => (
                    <li key={`${sg.path}:${sg.key}`} className="flex items-center gap-2">
                      <span className="font-mono">{sg.label}</span>
                      <span className="text-muted-foreground">
                        {String(sg.current)} → <b className="text-foreground">{String(sg.value)}</b>
                      </span>
                      {sg.reason && <span className="truncate text-muted-foreground">· {sg.reason}</span>}
                      <button onClick={() => applySuggestion(sg)} className="ml-auto rounded border border-border px-2 py-0.5 hover:bg-muted">
                        Apply
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          <div className="flex-1 overflow-y-auto p-6 space-y-6">
            {visibleSettings.length === 0 && (
              <div className="text-center text-sm text-muted-foreground py-12">
                {selectedConfig.settings.length === 0
                  ? "No editable settings found in this file. Use the Raw editor."
                  : "No settings match your search or filter."}
              </div>
            )}
            {Object.entries(groupedSettings).map(([category, settings]) => {
              const isCollapsed = collapsed.has(category) && !query;
              return (
                <div key={category} className="space-y-4">
                  <div className="flex items-center border-b border-border pb-2">
                    <button
                      onClick={() => toggleCategory(category)}
                      className="flex flex-1 items-center gap-2 text-sm font-semibold text-foreground text-left"
                    >
                      {isCollapsed ? <ChevronRight size={16} /> : <ChevronDown size={16} />}
                      {category}
                      <span className="text-xs font-normal text-muted-foreground">{settings.length}</span>
                    </button>
                    {settings.some(isModified) && (
                      <button
                        onClick={() => resetSection(settings)}
                        className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
                        title="Set every changed setting in this section back to its default (undoable)"
                      >
                        <RotateCcw size={12} /> Reset section
                      </button>
                    )}
                  </div>
                  {!isCollapsed &&
                    settings.map((setting, index) => (
                      <div key={`${setting.key}-${index}`} className="space-y-2">
                        <SettingWrapper
                          setting={setting}
                          onChange={(value) => handleSettingChange(setting.key, value)}
                          onAddComment={handleAddComment}
                          onDeleteComment={handleDeleteComment}
                          pinned={pins.has(setting.key)}
                          onTogglePin={(k) => {
                            togglePin(modId, k);
                            setPins(getPins(modId));
                          }}
                        />
                      </div>
                    ))}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {showReview && (
        <ReviewDialog
          changes={pending}
          onClose={() => setShowReview(false)}
          onSave={async () => {
            setShowReview(false);
            await handleSave();
          }}
        />
      )}
      {showHelp && <ShortcutsHelp onClose={() => setShowHelp(false)} />}

      {/* Raw Editor View */}
      {selectedConfig && currentViewMode === "raw" && (
        <div className="flex-1 flex flex-col p-4 gap-2">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            {(
              [
                ["default", "Compare with mod default", defaultText, "Side-by-side view: the config this mod ships in its jar (left) against your file (right)", "This mod's jar doesn't bundle a default for this file"],
                ["backup", "Compare with backup", hasBak ? "yes" : undefined, "Side-by-side view: the .bak made before your first save (left) against your file (right)", "No .bak backup exists for this file yet"],
              ] as const
            ).map(([id, label, available, hint, missing]) => (
              <button
                key={id}
                onClick={() => setDiffSource((v) => (v === id ? null : id))}
                disabled={!available}
                className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 border ${
                  diffSource === id && available ? "border-primary/50 text-primary" : "border-border text-muted-foreground hover:text-foreground"
                } disabled:opacity-40 disabled:pointer-events-none`}
                title={available ? hint : missing}
              >
                <GitCompare size={13} /> {label}
              </button>
            ))}
            {defaultText && (
              <button
                onClick={() => {
                  if (window.confirm(`Replace the editor text with the mod's default ${selectedConfig.name}? Nothing is written until you save.`)) {
                    handleRawContentChange(defaultText);
                  }
                }}
                className="rounded border border-border px-2.5 py-1 text-muted-foreground hover:text-foreground"
                title="Put the jar's default config into the editor (not saved until you save)"
              >
                Use mod default
              </button>
            )}
            {selectedConfig.name.toLowerCase().endsWith(".json") && baselineText === undefined && (
              <button
                onClick={() => {
                  try {
                    handleRawContentChange(JSON.stringify(JSON.parse(rawContent), null, 2) + "\n");
                  } catch (e) {
                    notifyWarning("Can't format", `Not valid JSON: ${e instanceof Error ? e.message : e}`);
                  }
                }}
                className="rounded border border-border px-2.5 py-1 text-muted-foreground hover:text-foreground"
                title="Re-indent this JSON file (not saved until you save)"
              >
                Format JSON
              </button>
            )}
            {baselineText !== undefined && (
              <span className="text-muted-foreground">
                Left: {diffSource === "backup" ? ".bak backup" : "jar default"} · Right: your file (editable, Ctrl+S saves)
              </span>
            )}
          </div>
          <div className="h-[calc(100vh-232px)] border border-border rounded-lg overflow-hidden">
            {baselineText !== undefined ? (
              <DiffEditor
                height="100%"
                language={monacoLanguageFor(selectedConfig.name)}
                original={baselineText}
                modified={rawContent}
                theme="vs-dark"
                keepCurrentOriginalModel
                keepCurrentModifiedModel
                options={{ ...monacoOptions, renderSideBySide: true, originalEditable: false }}
                onMount={(diffEditor) => {
                  const modified = diffEditor.getModifiedEditor();
                  modified.onDidChangeModelContent(() => handleRawContentChange(modified.getValue()));
                  modified.addCommand(2097, () => void saveRaw(modified.getValue()));
                }}
              />
            ) : (
              <Editor
                height="100%"
                language={monacoLanguageFor(selectedConfig.name)}
                value={rawContent}
                onChange={handleRawContentChange}
                theme="vs-dark"
                options={monacoOptions}
                onMount={(editor) => {
                  // Auto-save on Ctrl+S
                  editor.addCommand(2097, () => void saveRaw(editor.getValue()));
                }}
              />
            )}
          </div>
        </div>
      )}
    </div>
  );
}
