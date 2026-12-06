import { PendingChange } from "./saveReview";
import { X } from "lucide-react";

const fmt = (v: unknown): string => {
  const s = v !== null && typeof v === "object" ? JSON.stringify(v) : String(v);
  return s.length > 80 ? s.slice(0, 77) + "…" : s;
};

interface Props {
  changes: PendingChange[];
  onSave: () => void;
  onClose: () => void;
}

/** Before/after list of every unsaved edit, shown before writing to disk. */
export function ReviewDialog({ changes, onSave, onClose }: Props) {
  const files = Array.from(new Set(changes.map((c) => c.file)));
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 " onClick={onClose}>
      <div
        className="w-full max-w-2xl max-h-[80vh] flex flex-col rounded-lg border border-primary/30 bg-card shadow-lg"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-4 py-3 border-b border-border">
          <h2 className="text-sm font-semibold">
            Review {changes.length} change{changes.length === 1 ? "" : "s"} in {files.length} file{files.length === 1 ? "" : "s"}
          </h2>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground" title="Close" aria-label="Close">
            <X size={16} />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {changes.length === 0 && <p className="text-sm text-muted-foreground">Nothing to save.</p>}
          {files.map((file) => (
            <div key={file}>
              <div className="text-xs font-semibold text-primary mb-1">{file}</div>
              <ul className="space-y-1">
                {changes
                  .filter((c) => c.file === file)
                  .map((c) => (
                    <li key={`${c.kind}:${c.key}:${String(c.after)}`} className="grid grid-cols-[1fr_auto] gap-2 text-xs font-mono rounded bg-muted/40 px-2 py-1">
                      <span className="truncate">{c.kind === "note" ? `${c.key} (note)` : c.key}</span>
                      <span>
                        <span className="text-red-400/90 line-through">{fmt(c.before)}</span>
                        <span className="mx-1 text-muted-foreground">→</span>
                        <span className="text-green-400">{fmt(c.after)}</span>
                      </span>
                    </li>
                  ))}
              </ul>
            </div>
          ))}
        </div>
        <div className="flex items-center justify-between gap-2 px-4 py-3 border-t border-border">
          <span className="text-xs text-muted-foreground">A backup of the original is kept as <code>file.bak</code>.</span>
          <div className="flex gap-2">
            <button onClick={onClose} className="px-3 py-1.5 text-xs rounded border border-border hover:bg-muted">Cancel</button>
            <button
              onClick={onSave}
              disabled={changes.length === 0}
              className="px-3 py-1.5 text-xs rounded bg-primary text-primary-foreground disabled:opacity-40"
            >
              Save changes
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
