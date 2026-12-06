import { X } from "lucide-react";

const mod = typeof navigator !== "undefined" && /mac/i.test(navigator.platform) ? "⌘" : "Ctrl";

const SECTIONS: { title: string; items: [string, string][] }[] = [
  {
    title: "Anywhere",
    items: [
      [`${mod}+K`, "Command palette"],
      [`${mod}+F`, "Search every setting of every mod"],
      [`${mod}+Shift+P`, "Pack problems"],
      [`${mod}+Shift+G`, "Pack changes (vs defaults)"],
      [`${mod}+Shift+L`, "Config profiles"],
      ["?", "This help"],
    ],
  },
  {
    title: "Config editor",
    items: [
      [`${mod}+S`, "Save"],
      [`${mod}+Z / ${mod}+Shift+Z`, "Undo / redo the last setting edit"],
      ["/", "Search within the open file"],
      ["Review & save", "Toolbar button: see the before/after list first"],
      ["Esc (in search)", "Clear the search"],
    ],
  },
];

export function ShortcutsHelp({ onClose }: { onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 " onClick={onClose}>
      <div className="w-full max-w-md rounded-lg border border-primary/30 bg-card p-5 shadow-lg" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-sm font-semibold">Keyboard shortcuts</h2>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground" aria-label="Close"><X size={16} /></button>
        </div>
        {SECTIONS.map((sec) => (
          <div key={sec.title} className="mb-3">
            <div className="text-xs font-semibold text-primary mb-1">{sec.title}</div>
            <dl className="space-y-1">
              {sec.items.map(([k, d]) => (
                <div key={k} className="flex items-center justify-between text-xs">
                  <dt className="text-muted-foreground">{d}</dt>
                  <dd><kbd className="rounded border border-primary/30 bg-muted px-1.5 py-0.5 font-mono">{k}</kbd></dd>
                </div>
              ))}
            </dl>
          </div>
        ))}
      </div>
    </div>
  );
}
