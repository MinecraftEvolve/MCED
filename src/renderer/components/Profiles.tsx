import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { X, Loader2, Trash2 } from "lucide-react";
import { useAppStore } from "@/store";
import { configService } from "@/services/ConfigService";
import { enrichWithJarInfo } from "@/services/enrichMods";
import { applyPatch, buildPatch, parsePatch } from "@/services/configPatch";
import { profileNames, profilePath, profilesDir, sanitizeProfileName } from "@/services/profiles";
import { ConfigFile } from "@/types/config.types";

type Mods = Parameters<typeof buildPatch>[0];

/** Named sets of changed settings, stored with the instance so the team can switch between them. */
export function Profiles({ onClose }: { onClose: () => void }) {
  const { mods, currentInstance } = useAppStore();
  const instancePath = currentInstance?.path ?? "";
  const [names, setNames] = useState<string[]>([]);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ name: string; changes: ReturnType<typeof applyPatch>["changes"]; skipped: number } | null>(null);

  const refresh = useCallback(async () => {
    try {
      setNames(profileNames(await window.api.listDirectory(profilesDir(instancePath))));
    } catch {
      setNames([]); // no profiles folder yet
    }
  }, [instancePath]);
  useEffect(() => {
    refresh();
  }, [refresh]);

  async function save() {
    const clean = sanitizeProfileName(name);
    if (!clean) return;
    setBusy("Reading mod defaults…");
    try {
      const patch = buildPatch((await enrichWithJarInfo(mods)) as unknown as Mods);
      const res = await window.api.writeFile(profilePath(instancePath, clean), JSON.stringify(patch, null, 2) + "\n");
      if (!res.success) throw new Error("could not write the profile");
      const count = Object.values(patch.mods).reduce((n, f) => n + Object.values(f).reduce((m, kv) => m + Object.keys(kv).length, 0), 0);
      setMessage(`Saved “${clean}” with ${count} changed setting${count === 1 ? "" : "s"}.`);
      setName("");
      await refresh();
    } catch (e) {
      setMessage(`Save failed: ${e instanceof Error ? e.message : e}`);
    } finally {
      setBusy(null);
    }
  }

  /** Show what applying would change, without writing anything. */
  async function showPreview(profile: string) {
    if (preview?.name === profile) return setPreview(null);
    const res = await window.api.readFile(profilePath(instancePath, profile));
    try {
      if (!res.success || !res.content) throw new Error("unreadable");
      const r = applyPatch(mods as unknown as Mods, parsePatch(res.content));
      setPreview({ name: profile, changes: r.changes, skipped: r.skipped.length });
    } catch {
      setMessage(`“${profile}” could not be read.`);
    }
  }

  async function apply(profile: string) {
    setBusy("Applying…");
    try {
      const res = await window.api.readFile(profilePath(instancePath, profile));
      if (!res.success || !res.content) throw new Error("could not read the profile");
      const r = applyPatch(mods as unknown as Mods, parsePatch(res.content));
      let failed = 0;
      for (const cfg of r.changed as ConfigFile[]) if (!(await configService.saveConfig(cfg))) failed++;
      setMessage(
        failed
          ? `${failed} file(s) could not be written.`
          : `Applied “${profile}”: ${r.applied} changed, ${r.unchanged} already matched, ${r.skipped.length} skipped. Originals were backed up as .bak.`
      );
      if (r.changed.length) await useAppStore.getState().reloadMods?.();
      setPreview(null);
    } catch (e) {
      setMessage(`Apply failed: ${e instanceof Error ? e.message : e}`);
    } finally {
      setBusy(null);
    }
  }

  async function remove(profile: string) {
    if (!window.confirm(`Delete the profile “${profile}”?`)) return;
    await window.api.deleteFile(profilePath(instancePath, profile));
    await refresh();
  }

  return createPortal(
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/60" onClick={onClose}>
      <div className="mx-4 w-full max-w-md rounded-lg border border-border bg-card shadow-lg" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center border-b border-border px-5 py-3.5">
          <span className="text-sm font-semibold">Config profiles</span>
          <button onClick={onClose} className="ml-auto rounded p-1.5 text-muted-foreground hover:bg-muted" aria-label="Close"><X size={16} /></button>
        </div>
        <div className="space-y-3 px-5 py-4 text-xs text-muted-foreground">
          <p>
            A profile is the set of settings you changed from the defaults (for example “low-end” or “server”). It is stored
            in <span className="font-mono">.mced/profiles</span>, so your team can switch between them. Applying a profile
            only sets the values it contains; everything else is left alone.
          </p>
          <div className="flex gap-2">
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && save()}
              placeholder="Name for the current settings"
              className="min-w-0 flex-1 rounded border border-border bg-background px-2.5 py-1.5 text-foreground"
            />
            <button onClick={save} disabled={!!busy || !sanitizeProfileName(name)} className="rounded bg-primary px-3 py-1.5 font-medium text-primary-foreground disabled:opacity-40">
              Save
            </button>
          </div>
          <ul className="max-h-60 space-y-1 overflow-y-auto">
            {names.length === 0 && <li className="py-3 text-center">No profiles yet.</li>}
            {names.map((n) => (
              <li key={n} className="flex items-center gap-2 rounded border border-border/60 px-3 py-2">
                <span className="min-w-0 flex-1 truncate text-foreground">{n}</span>
                <button onClick={() => showPreview(n)} className="rounded border border-border px-2.5 py-1 text-foreground hover:bg-muted">
                  Preview
                </button>
                <button onClick={() => apply(n)} disabled={!!busy} className="rounded border border-border px-2.5 py-1 text-foreground hover:bg-muted disabled:opacity-40">
                  Apply
                </button>
                <button onClick={() => remove(n)} disabled={!!busy} title="Delete" className="rounded p-1 hover:bg-muted disabled:opacity-40">
                  <Trash2 size={13} />
                </button>
              </li>
            ))}
          </ul>
          {preview && (
            <div className="rounded border border-border/60 bg-background/50 p-2">
              <p className="mb-1 text-foreground">
                “{preview.name}” would change {preview.changes.length} setting{preview.changes.length === 1 ? "" : "s"}
                {preview.skipped ? `; ${preview.skipped} can't be applied here` : ""}.
              </p>
              <ul className="max-h-32 space-y-0.5 overflow-y-auto font-mono">
                {preview.changes.map((c, i) => (
                  <li key={i}>
                    {c.modId} · {c.key}: {JSON.stringify(c.from)} → <span className="text-foreground">{JSON.stringify(c.to)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {busy && (
            <p className="flex items-center gap-2"><Loader2 size={13} className="animate-spin" />{busy}</p>
          )}
          {message && <p className="text-foreground">{message}</p>}
        </div>
      </div>
    </div>,
    document.body
  );
}
