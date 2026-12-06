import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X, Download, Upload, Loader2, Check } from "lucide-react";
import { useAppStore } from "@/store";
import { configService } from "@/services/ConfigService";
import { applyPatch, buildPatch, parsePatch, PatchResult } from "@/services/configPatch";
import { ConfigFile } from "@/types/config.types";

export function ConfigPatch({ onClose }: { onClose: () => void }) {
  const { mods } = useAppStore();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [result, setResult] = useState<PatchResult | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  /** Defaults come from the jars (bundled configs, comments), so enrich a copy of every mod's configs first. */
  async function exportPatch() {
    setBusy(true);
    setMessage("Reading mod defaults…");
    try {
      const copies = JSON.parse(JSON.stringify(mods.filter((m) => !m.modId.startsWith("__")))) as typeof mods;
      let next = 0;
      const worker = async () => {
        while (next < copies.length) {
          const mod = copies[next++];
          if (!mod.jarPath || !mod.configFiles?.length) continue;
          try {
            const info = await window.api.getConfigHints(mod.jarPath, mod.modId);
            if (info?.success) await configService.applyJarInfo(mod.configFiles as unknown as ConfigFile[], info);
          } catch {
            /* defaults are best effort */
          }
        }
      };
      await Promise.all(Array.from({ length: 6 }, worker));
      const patch = buildPatch(copies as unknown as Parameters<typeof buildPatch>[0]);
      const count = Object.values(patch.mods).reduce(
        (n, files) => n + Object.values(files).reduce((m, kv) => m + Object.keys(kv).length, 0),
        0
      );
      const blob = new Blob([JSON.stringify(patch, null, 2)], { type: "application/json" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "mced-config-patch.json";
      a.click();
      URL.revokeObjectURL(a.href);
      setMessage(`Exported ${count} changed setting${count === 1 ? "" : "s"} from ${Object.keys(patch.mods).length} mod(s).`);
    } catch (e) {
      setMessage(`Export failed: ${e instanceof Error ? e.message : e}`);
    } finally {
      setBusy(false);
    }
  }

  async function importPatch(file: File) {
    setBusy(true);
    setResult(null);
    try {
      const patch = parsePatch(await file.text());
      const r = applyPatch(mods as unknown as Parameters<typeof applyPatch>[0], patch);
      let failed = 0;
      for (const cfg of r.changed as ConfigFile[]) {
        if (!(await configService.saveConfig(cfg))) failed++;
      }
      setResult(r);
      setMessage(
        failed
          ? `${failed} file(s) could not be written.`
          : `Applied ${r.applied} setting${r.applied === 1 ? "" : "s"} in ${r.changed.length} file(s). Originals were backed up as .bak.`
      );
      if (r.changed.length > 0) await useAppStore.getState().reloadMods?.();
    } catch (e) {
      setMessage(`Import failed: ${e instanceof Error ? e.message : e}`);
    } finally {
      setBusy(false);
    }
  }

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm" onClick={onClose}>
      <div className="w-full max-w-lg rounded-xl border border-primary/30 bg-card p-5 shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-2">
          <h2 className="text-sm font-semibold">Config patch</h2>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground"><X size={16} /></button>
        </div>
        <p className="text-xs text-muted-foreground mb-4">
          A patch is everything you changed from the defaults, as one small file. Export it to share your tweaks or to
          re-apply them after a modpack update; import one to apply someone else&apos;s.
        </p>
        <div className="flex gap-2">
          <button
            onClick={exportPatch}
            disabled={busy}
            className="flex-1 inline-flex items-center justify-center gap-2 rounded-lg border border-primary/30 px-3 py-2 text-sm hover:bg-primary/10 disabled:opacity-50"
          >
            {busy ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />} Export my changes
          </button>
          <button
            onClick={() => fileInput.current?.click()}
            disabled={busy}
            className="flex-1 inline-flex items-center justify-center gap-2 rounded-lg border border-primary/30 px-3 py-2 text-sm hover:bg-primary/10 disabled:opacity-50"
          >
            <Upload size={14} /> Apply a patch…
          </button>
          <input
            ref={fileInput}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) importPatch(f);
            }}
          />
        </div>
        {message && (
          <p className="mt-3 text-xs flex items-start gap-1.5">
            {result && <Check size={13} className="mt-0.5 text-green-400" />}
            {message}
          </p>
        )}
        {result && result.skipped.length > 0 && (
          <details className="mt-2 text-xs text-muted-foreground">
            <summary className="cursor-pointer">{result.skipped.length} skipped</summary>
            <ul className="mt-1 max-h-40 overflow-y-auto space-y-0.5 font-mono">
              {result.skipped.map((s, i) => (
                <li key={i}>{s.modId}/{s.file} · {s.key} — {s.reason}</li>
              ))}
            </ul>
          </details>
        )}
      </div>
    </div>,
    document.body
  );
}
