import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { X, Loader2 } from "lucide-react";
import { useAppStore } from "@/store";
import { CONFIG_EXTENSIONS_NO_DOT } from "../../shared/configFormats";
import { ConfigFile } from "@/types/config.types";
import { requestGoto } from "@/services/gotoSetting";
import { timeAgo } from "@/services/timeAgo";

interface Row {
  path: string;
  relativePath: string;
  mtime: number;
  modId?: string;
}

const MAX_ROWS = 60;

/** Config files ordered by when they were last written: what the game, a mod or you touched recently. */
export function RecentChanges({ onClose }: { onClose: () => void }) {
  const { mods, currentInstance, setSelectedMod, setViewMode } = useAppStore();
  const [rows, setRows] = useState<Row[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!currentInstance) return;
      const base = currentInstance.configFolder ?? `${currentInstance.path.replace(/[\\/]+$/, "")}/config`;
      const scan = await window.api.readdirRecursive(base, { extensions: CONFIG_EXTENSIONS_NO_DOT.map((e) => `.${e}`) });
      const files = scan.success && scan.files ? scan.files : [];
      const out: Row[] = [];
      let next = 0;
      const worker = async () => {
        while (next < files.length) {
          const f = files[next++];
          const st = await window.api.stat(f.path);
          if (st.success && st.stats) out.push({ path: f.path, relativePath: f.relativePath, mtime: st.stats.mtime });
        }
      };
      await Promise.all(Array.from({ length: 8 }, worker));
      const byPath = new Map<string, string>();
      for (const m of mods) for (const c of m.configFiles ?? []) byPath.set(c.path, m.modId);
      for (const r of out) r.modId = byPath.get(r.path);
      out.sort((a, b) => b.mtime - a.mtime);
      if (!cancelled) setRows(out.slice(0, MAX_ROWS));
    })();
    return () => {
      cancelled = true;
    };
    // a snapshot when the dialog opens
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const open = (r: Row) => {
    const mod = mods.find((m) => m.modId === r.modId);
    if (!mod) return;
    const name = ((mod.configFiles ?? []) as unknown as ConfigFile[]).find((c) => c.path === r.path)?.name;
    if (name) requestGoto({ modId: mod.modId, configName: name, key: "" });
    setSelectedMod(mod);
    setViewMode("mods");
    onClose();
  };

  return createPortal(
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/60" onClick={onClose}>
      <div className="mx-4 flex max-h-[80vh] w-full max-w-xl flex-col rounded-lg border border-border bg-card shadow-lg" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center border-b border-border px-5 py-3.5">
          <span className="text-sm font-semibold">Recently changed configs</span>
          <span className="ml-2 text-xs text-muted-foreground">newest first</span>
          <button onClick={onClose} className="ml-auto rounded p-1.5 text-muted-foreground hover:bg-muted" aria-label="Close"><X size={16} /></button>
        </div>
        <div className="flex-1 overflow-y-auto py-1">
          {rows === null ? (
            <div className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground"><Loader2 size={15} className="animate-spin" />Reading file times…</div>
          ) : rows.length === 0 ? (
            <p className="py-12 text-center text-sm text-muted-foreground">No config files found.</p>
          ) : (
            rows.map((r) => (
              <button
                key={r.path}
                onClick={() => open(r)}
                disabled={!r.modId}
                title={r.modId ? "Open in the editor" : "Not matched to an installed mod"}
                className="flex w-full items-baseline gap-3 px-5 py-1.5 text-left text-xs hover:bg-muted disabled:cursor-default disabled:hover:bg-transparent"
              >
                <span className="min-w-0 flex-1 truncate font-mono">{r.relativePath}</span>
                <span className="text-muted-foreground" title={new Date(r.mtime).toLocaleString()}>{timeAgo(r.mtime)}</span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
