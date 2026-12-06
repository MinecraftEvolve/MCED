import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { X, Loader2, Copy, Lightbulb, Download } from "lucide-react";
import { useAppStore } from "@/store";
import { enrichWithJarInfo } from "@/services/enrichMods";
import { changesMarkdown, changesToRecommendations, collectChanges, PackChange } from "@/services/packChanges";
import { parseRecommendations, recommendationsPath, serializeRecommendations } from "@/services/recommendations";
import { requestGoto } from "@/services/gotoSetting";
import { notifySuccess, notifyWarning } from "@/utils/notify";

const show = (v: unknown) => (typeof v === "string" ? v : JSON.stringify(v));

/** Everything in the pack that differs from the defaults, in one place. */
export function PackChanges({ onClose }: { onClose: () => void }) {
  const { mods, currentInstance, setSelectedMod, setViewMode } = useAppStore();
  const [changes, setChanges] = useState<PackChange[] | null>(null);
  const [filter, setFilter] = useState("");

  useEffect(() => {
    let cancelled = false;
    enrichWithJarInfo(mods).then((enriched) => {
      if (!cancelled) setChanges(collectChanges(enriched as unknown as Parameters<typeof collectChanges>[0]));
    });
    return () => {
      cancelled = true;
    };
    // a snapshot of the pack when the dialog opens
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const visible = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return (changes ?? []).filter((c) => !q || `${c.modName} ${c.file} ${c.key} ${c.label}`.toLowerCase().includes(q));
  }, [changes, filter]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(changesMarkdown(visible, currentInstance?.name ? `${currentInstance.name}: configuration changes` : undefined));
      notifySuccess("Copied", `${visible.length} change(s) copied as Markdown`);
    } catch {
      notifyWarning("Copy failed", "Clipboard is not available");
    }
  };

  const saveFile = () => {
    const md = changesMarkdown(visible, currentInstance?.name ? `${currentInstance.name}: configuration changes` : undefined);
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([md], { type: "text/markdown" }));
    a.download = "config-changes.md";
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const saveRecommendations = async () => {
    if (!currentInstance || visible.length === 0) return;
    const file = recommendationsPath(currentInstance.path);
    let existing = {};
    try {
      const res = await window.api.readFile(file);
      if (res.success && res.content) existing = parseRecommendations(res.content);
    } catch {
      /* start fresh */
    }
    const res = await window.api.writeFile(file, serializeRecommendations(changesToRecommendations(visible, existing)));
    if (res.success) notifySuccess("Saved", `${visible.length} setting(s) saved to .mced/recommendations.json`);
    else notifyWarning("Not saved", "Could not write .mced/recommendations.json");
  };

  const open = (c: PackChange) => {
    const mod = mods.find((m) => m.modId === c.modId);
    if (!mod) return;
    requestGoto({ modId: c.modId, configName: c.file, key: c.key });
    setSelectedMod(mod);
    setViewMode("mods");
    onClose();
  };

  let lastMod = "";
  return createPortal(
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/60" onClick={onClose}>
      <div className="mx-4 flex max-h-[85vh] w-full max-w-3xl flex-col rounded-lg border border-border bg-card shadow-lg" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-3 border-b border-border px-5 py-3.5">
          <span className="text-sm font-semibold">Pack changes</span>
          <span className="text-xs text-muted-foreground">everything that differs from the defaults</span>
          <button onClick={onClose} className="ml-auto rounded p-1.5 text-muted-foreground hover:bg-muted" aria-label="Close"><X size={16} /></button>
        </div>
        {changes === null ? (
          <div className="flex items-center justify-center gap-2 py-16 text-sm text-muted-foreground">
            <Loader2 size={16} className="animate-spin" /> Reading mod jars for defaults…
          </div>
        ) : (
          <>
            <div className="flex items-center gap-2 border-b border-border px-5 py-2.5">
              <input
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                placeholder="Filter by mod, file or setting"
                className="min-w-0 flex-1 rounded border border-border bg-background px-2.5 py-1.5 text-xs"
              />
              <span className="text-xs text-muted-foreground">{visible.length} of {changes.length}</span>
              <button onClick={copy} disabled={visible.length === 0} className="inline-flex items-center gap-1.5 rounded border border-border px-2.5 py-1.5 text-xs hover:bg-muted disabled:opacity-40">
                <Copy size={12} /> Copy as Markdown
              </button>
              <button onClick={saveFile} disabled={visible.length === 0} className="inline-flex items-center gap-1.5 rounded border border-border px-2.5 py-1.5 text-xs hover:bg-muted disabled:opacity-40">
                <Download size={12} /> Save .md
              </button>
              <button onClick={saveRecommendations} disabled={visible.length === 0} title="Write these values to .mced/recommendations.json so the whole pack gets them suggested" className="inline-flex items-center gap-1.5 rounded border border-border px-2.5 py-1.5 text-xs hover:bg-muted disabled:opacity-40">
                <Lightbulb size={12} /> Save as recommendations
              </button>
            </div>
            <div className="flex-1 overflow-y-auto">
              {visible.length === 0 && <p className="py-12 text-center text-sm text-muted-foreground">Nothing differs from the defaults.</p>}
              {visible.map((c, i) => {
                const header = c.modName !== lastMod;
                lastMod = c.modName;
                return (
                  <div key={i}>
                    {header && <div className="sticky top-0 border-b border-border/60 bg-card px-5 pt-3 pb-1 text-xs font-semibold">{c.modName}</div>}
                    <button onClick={() => open(c)} className="flex w-full items-baseline gap-2 px-5 py-1.5 text-left text-xs hover:bg-muted">
                      <span className="font-mono">{c.key}</span>
                      <span className="text-muted-foreground">{c.file}</span>
                      <span className="ml-auto font-mono text-muted-foreground">
                        {show(c.defaultValue)} → <span className="text-foreground">{show(c.value)}</span>
                      </span>
                    </button>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>
    </div>,
    document.body
  );
}
