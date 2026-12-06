import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { X, Star } from "lucide-react";
import { useAppStore } from "@/store";
import { ConfigFile } from "@/types/config.types";
import { getPins, initPins } from "@/services/pins";
import { requestGoto } from "@/services/gotoSetting";

interface Row {
  modId: string;
  modName: string;
  file: string;
  key: string;
  label: string;
  value: unknown;
}

const show = (v: unknown) => (typeof v === "string" ? v : JSON.stringify(v));

/** All starred settings of the pack in one list. */
export function PinnedOverview({ onClose }: { onClose: () => void }) {
  const { mods, currentInstance, setSelectedMod, setViewMode } = useAppStore();
  const [rows, setRows] = useState<Row[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    initPins(currentInstance?.path).then(() => {
      if (cancelled) return;
      const out: Row[] = [];
      for (const mod of mods) {
        const pins = getPins(mod.modId);
        if (pins.size === 0) continue;
        for (const cfg of (mod.configFiles ?? []) as unknown as ConfigFile[]) {
          for (const s of cfg.settings) {
            if (pins.has(s.key)) out.push({ modId: mod.modId, modName: mod.name ?? mod.modId, file: cfg.name, key: s.key, label: s.label ?? s.key, value: s.value });
          }
        }
      }
      setRows(out.sort((a, b) => a.modName.localeCompare(b.modName) || a.key.localeCompare(b.key)));
    });
    return () => {
      cancelled = true;
    };
  }, [mods, currentInstance?.path]);

  const open = (r: Row) => {
    const mod = mods.find((m) => m.modId === r.modId);
    if (!mod) return;
    requestGoto({ modId: r.modId, configName: r.file, key: r.key });
    setSelectedMod(mod);
    setViewMode("mods");
    onClose();
  };

  return createPortal(
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/60" onClick={onClose}>
      <div className="mx-4 flex max-h-[80vh] w-full max-w-xl flex-col rounded-lg border border-border bg-card shadow-lg" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center border-b border-border px-5 py-3.5">
          <Star size={14} className="mr-2 text-primary" />
          <span className="text-sm font-semibold">Pinned settings</span>
          <button onClick={onClose} className="ml-auto rounded p-1.5 text-muted-foreground hover:bg-muted" aria-label="Close"><X size={16} /></button>
        </div>
        <div className="flex-1 overflow-y-auto py-1">
          {rows === null ? null : rows.length === 0 ? (
            <p className="px-5 py-12 text-center text-sm text-muted-foreground">Nothing pinned yet. Hover a setting and click its star.</p>
          ) : (
            rows.map((r, i) => (
              <button key={i} onClick={() => open(r)} className="flex w-full items-baseline gap-2 px-5 py-2 text-left text-xs hover:bg-muted">
                <span className="text-muted-foreground">{r.modName}</span>
                <span className="font-mono">{r.label}</span>
                <span className="ml-auto font-mono text-muted-foreground">{show(r.value)}</span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
