import React, { useEffect, useMemo, useRef, useState } from "react";
import { Search, X, FileText, CornerDownLeft } from "lucide-react";
import { smartSearchService } from "@/services/SmartSearchService";
import { isModified } from "./ConfigEditor/settingFilter";

interface SmartSearchProps {
  isOpen: boolean;
  onClose: () => void;
  /** Called with the chosen setting; the host navigates to it. */
  onSelect?: (target: { modId: string; configName: string; key: string }) => void;
  initialQuery?: string;
}

const MAX_RESULTS = 200;

const preview = (v: unknown): string => {
  const s = Array.isArray(v) || (v && typeof v === "object") ? JSON.stringify(v) : String(v);
  return s.length > 60 ? s.slice(0, 57) + "…" : s;
};

/** Search every setting of every mod's config (names, descriptions, values). */
export function SmartSearch({ isOpen, onClose, onSelect, initialQuery = "" }: SmartSearchProps) {
  const [query, setQuery] = useState(initialQuery);
  const [changedOnly, setChangedOnly] = useState(false);
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    setQuery(initialQuery);
    const t = setTimeout(() => inputRef.current?.focus(), 50);
    return () => clearTimeout(t);
  }, [isOpen, initialQuery]);

  const results = useMemo(() => {
    if (!isOpen) return [];
    // no query + "changed" filter = a modpack-wide list of everything that was customised
    if (!query.trim() && !changedOnly) return [];
    let found = query.trim() ? smartSearchService.search(query) : smartSearchService.all();
    if (changedOnly) found = found.filter((r) => isModified(r.item.setting));
    return found.slice(0, MAX_RESULTS);
  }, [isOpen, query, changedOnly]);

  useEffect(() => setActive(0), [query, changedOnly]);

  const choose = (i: number) => {
    const r = results[i];
    if (!r) return;
    onSelect?.({ modId: r.item.modId, configName: r.item.configFile, key: r.item.setting.key });
    onClose();
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") onClose();
    else if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((a) => Math.min(a + 1, results.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, 0));
    } else if (e.key === "Enter") choose(active);
  };

  if (!isOpen) return null;
  const indexed = smartSearchService.getIndexedCount();

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 pt-20 backdrop-blur-sm" onClick={onClose}>
      <div
        className="w-full max-w-2xl rounded-2xl border-2 border-primary/30 bg-card shadow-2xl shadow-black/50"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="border-b-2 border-primary/20 p-4">
          <div className="relative">
            <input
              ref={inputRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={onKeyDown}
              placeholder="Search every setting… e.g. render distance, mod:create, value:true"
              className="w-full rounded-xl border-2 border-primary/20 bg-secondary/60 px-4 py-3 pl-12 text-lg text-foreground outline-none focus:border-primary/50"
            />
            <Search className="absolute left-4 top-3.5 h-6 w-6 text-muted-foreground" />
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <button
              onClick={() => setChangedOnly((v) => !v)}
              className={`rounded-full border px-2 py-0.5 transition-colors ${
                changedOnly
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-primary/20 hover:border-primary/50"
              }`}
            >
              Changed from default
            </button>
            <span className="ml-auto">
              {results.length > 0 ? `${results.length} shown · ` : ""}
              {indexed} settings indexed
            </span>
          </div>
        </div>

        <div className="max-h-[60vh] overflow-y-auto p-3">
          {results.length === 0 ? (
            <div className="py-8 text-center text-sm text-muted-foreground">
              {query.trim() || changedOnly
                ? changedOnly && !query.trim()
                  ? "Nothing differs from the defaults yet"
                  : "No matching settings"
                : indexed === 0
                  ? "Open an instance to search its settings"
                  : "Type to search names, descriptions and values. Prefixes: mod:, type:, value:"}
            </div>
          ) : (
            <ul className="space-y-1">
              {results.map((r, i) => (
                <li key={`${r.item.modId}|${r.item.configFile}|${r.item.setting.key}|${i}`}>
                  <button
                    onClick={() => choose(i)}
                    onMouseMove={() => setActive(i)}
                    className={`flex w-full items-start gap-3 rounded-lg border p-2.5 text-left transition-colors ${
                      i === active ? "border-primary/40 bg-primary/10" : "border-transparent hover:bg-primary/5"
                    }`}
                  >
                    <FileText className="mt-0.5 h-4 w-4 flex-shrink-0 text-primary" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline gap-2">
                        <span className="truncate text-sm font-medium text-foreground">{r.item.setting.key}</span>
                        <span className="truncate font-mono text-xs text-primary/80">= {preview(r.item.setting.value)}</span>
                        {isModified(r.item.setting) && (
                          <span className="rounded bg-primary/10 px-1 text-[10px] text-primary">changed</span>
                        )}
                      </div>
                      <div className="truncate text-xs text-muted-foreground">
                        {r.item.modName} · {r.item.configFile}
                        {r.item.setting.description ? ` — ${r.item.setting.description}` : ""}
                      </div>
                    </div>
                    {i === active && <CornerDownLeft className="mt-1 h-3.5 w-3.5 text-muted-foreground" />}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-primary/10 px-4 py-3 text-xs text-muted-foreground">
          <span>↑↓ to move · Enter to open · Esc to close</span>
          <button onClick={onClose} className="inline-flex items-center gap-1 rounded-lg border border-primary/20 px-2 py-1 hover:bg-primary/10">
            <X className="h-3.5 w-3.5" /> Close
          </button>
        </div>
      </div>
    </div>
  );
}
