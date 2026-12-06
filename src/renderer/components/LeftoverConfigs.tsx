import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { X, Loader2 } from "lucide-react";
import { useAppStore } from "@/store";
import { configService } from "@/services/ConfigService";
import { ConfigFile } from "@/types/config.types";
import { notifySuccess, notifyWarning } from "@/utils/notify";

/**
 * Config files that don't belong to any installed mod (usually left behind by removed mods). Selected files are
 * archived to `.mced/archive/` and then removed from the config folder, so nothing is lost.
 */
export function LeftoverConfigs({ onClose }: { onClose: () => void }) {
  const { mods, currentInstance } = useAppStore();
  const instancePath = currentInstance?.path.replace(/[\\/]+$/, "") ?? "";
  const [files, setFiles] = useState<ConfigFile[] | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);

  async function load() {
    setFiles(null);
    const realIds = mods.map((m) => m.modId).filter((id) => !id.startsWith("__"));
    const { other } = await configService.loadInstanceConfigs(instancePath, realIds, {
      configFolder: currentInstance?.configFolder,
      defaultConfigsFolder: `${instancePath}/defaultconfigs`,
    });
    setFiles(other);
    setPicked(new Set());
  }
  useEffect(() => {
    load();
    // a snapshot when the dialog opens
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const toggle = (path: string) =>
    setPicked((p) => {
      const n = new Set(p);
      if (!n.delete(path)) n.add(path);
      return n;
    });

  async function archive() {
    if (!files) return;
    setBusy(true);
    let done = 0;
    let failed = 0;
    try {
      for (const f of files.filter((x) => picked.has(x.path))) {
        const read = await window.api.readFile(f.path);
        // keep only real path segments: no empty, "." or ".." parts can survive, however they are spelled
        const rel = f.name.split(/[\\/]+/).filter((seg) => seg && seg !== "." && seg !== "..").join("/");
        const written =
          read.success && typeof read.content === "string"
            ? await window.api.writeFile(`${instancePath}/.mced/archive/${rel}`, read.content)
            : { success: false };
        // only remove the original once the copy is safely written
        const removed = written.success ? await window.api.deleteFile(f.path) : { success: false };
        if (removed.success) done++;
        else failed++;
      }
    } finally {
      setBusy(false);
    }
    if (failed) notifyWarning("Some files were kept", `${failed} file(s) could not be archived and were left in place.`);
    if (done) notifySuccess("Archived", `${done} file(s) moved to .mced/archive/`);
    await load();
  }

  return createPortal(
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/60" onClick={onClose}>
      <div className="mx-4 flex max-h-[80vh] w-full max-w-xl flex-col rounded-lg border border-border bg-card shadow-lg" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center border-b border-border px-5 py-3.5">
          <span className="text-sm font-semibold">Leftover configs</span>
          <button onClick={onClose} className="ml-auto rounded p-1.5 text-muted-foreground hover:bg-muted" aria-label="Close"><X size={16} /></button>
        </div>
        <p className="px-5 pt-3 text-xs text-muted-foreground">
          Config files that no installed mod claims, often left behind by removed mods. Some belong to the game, a
          launcher or a library without a mod entry, so nothing is selected by default. Archiving moves a file to{" "}
          <span className="font-mono">.mced/archive/</span>.
        </p>
        <div className="flex-1 overflow-y-auto py-2">
          {files === null ? (
            <div className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground"><Loader2 size={15} className="animate-spin" />Scanning…</div>
          ) : files.length === 0 ? (
            <p className="py-12 text-center text-sm text-muted-foreground">Every config file belongs to an installed mod.</p>
          ) : (
            files.map((f) => (
              <label key={f.path} className="flex cursor-pointer items-center gap-3 px-5 py-1.5 text-xs hover:bg-muted">
                <input type="checkbox" checked={picked.has(f.path)} onChange={() => toggle(f.path)} />
                <span className="truncate font-mono">{f.name}</span>
              </label>
            ))
          )}
        </div>
        <div className="flex items-center gap-3 border-t border-border px-5 py-3 text-xs">
          <span className="text-muted-foreground">{files ? `${files.length} file${files.length === 1 ? "" : "s"}, ${picked.size} selected` : ""}</span>
          <button onClick={archive} disabled={busy || picked.size === 0} className="ml-auto rounded bg-primary px-3 py-1.5 font-medium text-primary-foreground disabled:opacity-40">
            Archive selected
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
