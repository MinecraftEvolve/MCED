import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { X, Loader2, CheckCircle2, AlertTriangle, AlertCircle, RefreshCw } from "lucide-react";
import { useAppStore } from "@/store";
import { enrichWithJarInfo } from "@/services/enrichMods";
import { PackIssue, scanPack } from "@/services/packValidation";
import { requestGoto } from "@/services/gotoSetting";

/** Scans every mod's config for problems at once and jumps to the offending setting on click. */
export function PackValidator({ onClose }: { onClose: () => void }) {
  const { mods, setSelectedMod, setViewMode } = useAppStore();
  const [progress, setProgress] = useState<[number, number] | null>([0, 1]);
  const [issues, setIssues] = useState<PackIssue[]>([]);
  const [scanned, setScanned] = useState(0);
  const [run, setRun] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setProgress([0, 1]);
    (async () => {
      const enriched = await enrichWithJarInfo(mods, (d, t) => !cancelled && setProgress([d, t]));
      if (cancelled) return;
      setIssues(scanPack(enriched as unknown as Parameters<typeof scanPack>[0]));
      setScanned(enriched.reduce((n, m) => n + (m.configFiles?.length ?? 0), 0));
      setProgress(null);
    })();
    return () => {
      cancelled = true;
    };
    // mods is read once per run on purpose: a scan is a snapshot
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run]);

  const byMod = useMemo(() => {
    const map = new Map<string, PackIssue[]>();
    for (const i of issues) map.set(i.modId, [...(map.get(i.modId) ?? []), i]);
    return [...map.entries()];
  }, [issues]);

  const open = (i: PackIssue) => {
    const mod = mods.find((m) => m.modId === i.modId);
    if (!mod) return;
    if (i.key) requestGoto({ modId: i.modId, configName: i.configName, key: i.key });
    setSelectedMod(mod);
    setViewMode("mods");
    onClose();
  };

  const errors = issues.filter((i) => i.severity === "error").length;

  return createPortal(
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/60" onClick={onClose}>
      <div
        className="mx-4 flex max-h-[85vh] w-full max-w-3xl flex-col rounded-lg border border-border bg-card shadow-lg"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 border-b border-border px-5 py-3.5">
          <span className="text-sm font-semibold">Pack problems</span>
          <span className="text-xs text-muted-foreground">values outside known ranges or option lists, unreadable files</span>
          <button onClick={() => setRun((n) => n + 1)} title="Scan again" className="ml-auto rounded p-1.5 text-muted-foreground hover:bg-muted">
            <RefreshCw size={14} />
          </button>
          <button onClick={onClose} className="rounded p-1.5 text-muted-foreground hover:bg-muted">
            <X size={16} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto">
          {progress ? (
            <div className="flex items-center justify-center gap-2 py-16 text-sm text-muted-foreground">
              <Loader2 size={16} className="animate-spin" />
              Reading mod jars for ranges and defaults… {progress[0]}/{progress[1]}
            </div>
          ) : issues.length === 0 ? (
            <div className="flex flex-col items-center gap-2 py-16 text-sm text-muted-foreground">
              <CheckCircle2 size={28} className="text-green-400" />
              No problems found in {scanned} config file{scanned === 1 ? "" : "s"}.
            </div>
          ) : (
            <>
              <div className="sticky top-0 border-b border-border bg-card px-5 py-2.5 text-xs text-muted-foreground">
                {errors} value problem{errors === 1 ? "" : "s"}, {issues.length - errors} unreadable file
                {issues.length - errors === 1 ? "" : "s"} · {byMod.length} mod{byMod.length === 1 ? "" : "s"} · {scanned} file{scanned === 1 ? "" : "s"} scanned
              </div>
              {byMod.map(([modId, list]) => (
                <div key={modId} className="border-b border-border/60 px-5 py-3">
                  <div className="mb-1.5 text-xs font-semibold">{list[0].modName}</div>
                  <ul className="space-y-0.5">
                    {list.map((i, idx) => (
                      <li key={idx}>
                        <button
                          onClick={() => open(i)}
                          className="flex w-full items-start gap-2 rounded px-2 py-1.5 text-left text-xs hover:bg-muted"
                        >
                          {i.severity === "error" ? (
                            <AlertCircle size={13} className="mt-0.5 shrink-0 text-red-400" />
                          ) : (
                            <AlertTriangle size={13} className="mt-0.5 shrink-0 text-amber-400" />
                          )}
                          <span className="min-w-0">
                            <span className="font-mono">{i.key || i.configName}</span>
                            {i.key && <span className="text-muted-foreground"> · {i.configName}</span>}
                            <span className="block text-muted-foreground">{i.message}</span>
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
