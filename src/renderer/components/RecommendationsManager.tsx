import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { X, Trash2 } from "lucide-react";
import { useAppStore } from "@/store";
import {
  parseRecommendations,
  recommendationsPath,
  RecommendationMap,
  removeRecommendation,
  serializeRecommendations,
} from "@/services/recommendations";

const show = (v: unknown) => (typeof v === "string" ? v : JSON.stringify(v));

/** Review and prune the recommendations stored with this instance. */
export function RecommendationsManager({ onClose }: { onClose: () => void }) {
  const { currentInstance } = useAppStore();
  const file = currentInstance ? recommendationsPath(currentInstance.path) : "";
  const [map, setMap] = useState<RecommendationMap | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    window.api.readFile(file).then((res) => {
      try {
        setMap(res.success && res.content ? parseRecommendations(res.content) : {});
      } catch (e) {
        setMap({});
        setError(`.mced/recommendations.json could not be read: ${e instanceof Error ? e.message : e}`);
      }
    });
  }, [file]);

  async function remove(modId: string, f: string | undefined, key: string) {
    if (!map) return;
    const next = removeRecommendation(map, modId, f, key);
    const res = await window.api.writeFile(file, serializeRecommendations(next));
    if (res.success) setMap(next);
    else setError("Could not write .mced/recommendations.json");
  }

  const entries = Object.entries(map ?? {});
  return createPortal(
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/60" onClick={onClose}>
      <div className="mx-4 flex max-h-[80vh] w-full max-w-xl flex-col rounded-lg border border-border bg-card shadow-lg" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center border-b border-border px-5 py-3.5">
          <span className="text-sm font-semibold">Recommendations</span>
          <span className="ml-2 text-xs text-muted-foreground">shared in .mced/recommendations.json</span>
          <button onClick={onClose} className="ml-auto rounded p-1.5 text-muted-foreground hover:bg-muted"><X size={16} /></button>
        </div>
        {error && <p className="px-5 pt-3 text-xs text-amber-400">{error}</p>}
        <div className="flex-1 overflow-y-auto py-2">
          {map && entries.length === 0 && (
            <p className="px-5 py-12 text-center text-sm text-muted-foreground">
              No recommendations yet. Use the lightbulb in the editor, or Pack Changes → Save as recommendations.
            </p>
          )}
          {entries.map(([modId, list]) => (
            <div key={modId} className="px-5 py-2">
              <div className="mb-1 text-xs font-semibold">{modId}</div>
              {list.map((r) => (
                <div key={`${r.file}:${r.key}`} className="flex items-center gap-2 py-1 text-xs">
                  <span className="font-mono">{r.key}</span>
                  <span className="text-muted-foreground">{r.file}</span>
                  <span className="ml-auto font-mono">{show(r.value)}</span>
                  <button onClick={() => remove(modId, r.file, r.key)} title="Remove" className="rounded p-1 text-muted-foreground hover:bg-muted">
                    <Trash2 size={12} />
                  </button>
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>,
    document.body
  );
}
