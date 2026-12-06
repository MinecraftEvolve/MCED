import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { X, Loader2, Camera, GitCompare, Check } from "lucide-react";
import { useAppStore } from "@/store";
import { configService } from "@/services/ConfigService";
import { enrichWithJarInfo } from "@/services/enrichMods";
import { applyPatch, buildPatch, ConfigPatch, parsePatch } from "@/services/configPatch";
import { buildUpdateReport } from "@/services/updateReport";
import { ConfigFile } from "@/types/config.types";

const show = (v: unknown) => (typeof v === "string" ? v : JSON.stringify(v));

type Mods = Parameters<typeof buildPatch>[0];

/**
 * Modpack update assistant. Before updating the pack it stores a snapshot of your changes (a config patch with a
 * baseline); after updating it compares the new pack against that snapshot and re-applies your changes.
 */
export function UpdateAssistant({ onClose }: { onClose: () => void }) {
  const { mods, currentInstance } = useAppStore();
  const snapshotPath = currentInstance ? `${currentInstance.path.replace(/[\\/]+$/, "")}/.mced/update-snapshot.json` : "";
  const [stored, setStored] = useState<ConfigPatch | null | undefined>(undefined);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [current, setCurrent] = useState<Mods | null>(null);

  useEffect(() => {
    if (!snapshotPath) return;
    window.api.readFile(snapshotPath).then((res) => {
      try {
        setStored(res.success && res.content ? parsePatch(res.content) : null);
      } catch {
        setStored(null);
      }
    });
  }, [snapshotPath]);

  async function saveSnapshot() {
    setBusy("Reading mod defaults…");
    try {
      const enriched = (await enrichWithJarInfo(mods)) as unknown as Mods;
      const patch = buildPatch(enriched);
      const res = await window.api.writeFile(snapshotPath, JSON.stringify(patch, null, 2) + "\n");
      if (!res.success) throw new Error("could not write .mced/update-snapshot.json");
      setStored(patch);
      setMessage(`Snapshot saved: ${Object.keys(patch.mods).length} mod(s) with changes. Now update the pack, then reopen this tool.`);
    } catch (e) {
      setMessage(`Snapshot failed: ${e instanceof Error ? e.message : e}`);
    } finally {
      setBusy(null);
    }
  }

  async function compare() {
    setBusy("Reading mod defaults…");
    try {
      setCurrent((await enrichWithJarInfo(mods)) as unknown as Mods);
    } finally {
      setBusy(null);
    }
  }

  const report = useMemo(() => (stored && current ? buildUpdateReport(current, stored) : null), [stored, current]);

  async function reapply() {
    if (!stored || !current) return;
    setBusy("Applying…");
    try {
      const r = applyPatch(current, stored);
      let failed = 0;
      for (const cfg of r.changed as ConfigFile[]) if (!(await configService.saveConfig(cfg))) failed++;
      setMessage(
        failed
          ? `${failed} file(s) could not be written.`
          : `Re-applied ${r.applied} setting${r.applied === 1 ? "" : "s"} in ${r.changed.length} file(s). Originals were backed up as .bak.`
      );
      if (r.changed.length) await useAppStore.getState().reloadMods?.();
      setCurrent(null);
    } finally {
      setBusy(null);
    }
  }

  const Section = ({ title, count, children }: { title: string; count: number; children: React.ReactNode }) =>
    count === 0 ? null : (
      <details className="border-t border-border/60 px-5 py-2.5 text-xs" open={count <= 8}>
        <summary className="cursor-pointer font-medium">
          {title} <span className="text-muted-foreground">({count})</span>
        </summary>
        <ul className="mt-1.5 max-h-44 space-y-0.5 overflow-y-auto font-mono text-muted-foreground">{children}</ul>
      </details>
    );

  return createPortal(
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/60" onClick={onClose}>
      <div
        className="mx-4 flex max-h-[88vh] w-full max-w-2xl flex-col rounded-lg border border-border bg-card shadow-lg"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center border-b border-border px-5 py-3.5">
          <span className="text-sm font-semibold">Modpack update assistant</span>
          <button onClick={onClose} aria-label="Close" className="ml-auto rounded p-1.5 text-muted-foreground hover:bg-muted">
            <X size={16} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto">
          <div className="space-y-3 px-5 py-4 text-xs text-muted-foreground">
            <p>
              <b className="text-foreground">1 · Before updating</b> — save a snapshot of everything you changed from the defaults,
              plus the mod versions and settings the pack has now.
            </p>
            <button
              onClick={saveSnapshot}
              disabled={!!busy}
              className="inline-flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm text-foreground hover:bg-muted disabled:opacity-50"
            >
              <Camera size={14} /> Save snapshot
            </button>
            {stored && (
              <p>
                Stored snapshot from {new Date(stored.createdAt).toLocaleString()} ·{" "}
                {Object.keys(stored.meta?.modVersions ?? {}).length} mods
                {stored.meta ? "" : " (no baseline - saved by an older version, so only re-applying is available)"}.
              </p>
            )}
            <p>
              <b className="text-foreground">2 · After updating</b> — compare the new pack against the snapshot and put your changes back.
            </p>
            <button
              onClick={compare}
              disabled={!!busy || !stored}
              className="inline-flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm text-foreground hover:bg-muted disabled:opacity-40"
            >
              <GitCompare size={14} /> Compare with snapshot
            </button>
            {stored === null && <p>No snapshot in this instance yet.</p>}
          </div>

          {busy && (
            <div className="flex items-center gap-2 border-t border-border/60 px-5 py-3 text-xs text-muted-foreground">
              <Loader2 size={14} className="animate-spin" />
              {busy}
            </div>
          )}
          {message && (
            <p className="flex items-start gap-1.5 border-t border-border/60 px-5 py-3 text-xs">
              <Check size={13} className="mt-0.5 text-green-400" />
              {message}
            </p>
          )}

          {report && (
            <>
              <Section title="Mods updated" count={report.modsUpdated.length}>
                {report.modsUpdated.map((m) => (
                  <li key={m.modId}>{m.modId}: {m.from} → {m.to}</li>
                ))}
              </Section>
              <Section title="Mods added" count={report.modsAdded.length}>
                {report.modsAdded.map((m) => <li key={m.modId}>{m.modId} {m.version ?? ""}</li>)}
              </Section>
              <Section title="Mods removed" count={report.modsRemoved.length}>
                {report.modsRemoved.map((m) => <li key={m.modId}>{m.modId} {m.version ?? ""}</li>)}
              </Section>
              <Section title="Upstream defaults changed under your overrides" count={report.defaultChanges.length}>
                {report.defaultChanges.map((d, i) => (
                  <li key={i}>
                    {d.modId}/{d.file} · {d.key}: default {show(d.was)} → {show(d.now)} (yours: {show(d.yours)})
                  </li>
                ))}
              </Section>
              <Section title="New settings" count={report.newKeys.length}>
                {report.newKeys.map((k, i) => <li key={i}>{k.modId}/{k.file} · {k.key}</li>)}
              </Section>
              <Section title="Settings that no longer exist" count={report.removedKeys.length}>
                {report.removedKeys.map((k, i) => <li key={i}>{k.modId}/{k.file} · {k.key}</li>)}
              </Section>
              <Section title="Can't be re-applied" count={report.preview.skipped.length}>
                {report.preview.skipped.map((s, i) => <li key={i}>{s.modId}/{s.file} · {s.key} — {s.reason}</li>)}
              </Section>
              <div className="flex items-center gap-3 border-t border-border px-5 py-3 text-xs">
                <span className="text-muted-foreground">
                  Re-applying changes {report.preview.applied} setting{report.preview.applied === 1 ? "" : "s"}; {report.preview.unchanged} already match.
                </span>
                <button
                  onClick={reapply}
                  disabled={!!busy || report.preview.applied === 0}
                  className="ml-auto rounded-lg bg-primary px-3 py-2 text-sm font-medium text-primary-foreground disabled:opacity-40"
                >
                  Re-apply my changes
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
