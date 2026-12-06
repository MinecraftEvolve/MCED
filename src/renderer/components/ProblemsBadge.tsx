import { useMemo } from "react";
import { AlertTriangle } from "lucide-react";
import { useAppStore } from "@/store";
import { scanPack } from "@/services/packValidation";

/**
 * Header pill with the number of bad values we can already see in the loaded configs (ranges from the files' own
 * comments; the Pack problems tool additionally reads the mod jars). Opens that tool.
 */
export function ProblemsBadge() {
  const { mods } = useAppStore();
  const count = useMemo(
    () => scanPack(mods as unknown as Parameters<typeof scanPack>[0]).filter((i) => i.severity === "error").length,
    [mods]
  );
  if (count === 0) return null;
  return (
    <button
      onClick={() => window.dispatchEvent(new CustomEvent("mced:tool", { detail: "packValidator" }))}
      title="Settings with values outside their allowed range. Click for the full list."
      className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-xs font-medium text-amber-400 hover:bg-amber-500/15"
    >
      <AlertTriangle size={12} /> {count} problem{count === 1 ? "" : "s"}
    </button>
  );
}
