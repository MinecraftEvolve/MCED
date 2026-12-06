import React, { useMemo } from "react";
import { scanPack } from "@/services/packValidation";
import { sameValue } from "@/services/formats/common";
import { ModInfo } from "@shared/types/mod.types";
import { useSettingsStore } from "@/store/settingsStore";
import { useUpdateStore } from "@/store/updateStore";

interface ModListItemProps {
  mod: ModInfo;
  isSelected: boolean;
  onClick: () => void;
}

export const ModListItem = React.memo(function ModListItem({
  mod,
  isSelected,
  onClick,
}: ModListItemProps) {
  const { settings } = useSettingsStore();
  const isCompact = settings.compactMode;
  const getUpdate = useUpdateStore((s) => s.getUpdate);
  const hasUpdate = !!getUpdate(mod.modId);
  const counts = useMemo(() => {
    let total = 0;
    let changed = 0;
    for (const cfg of (mod as unknown as { configFiles?: { settings: { value: unknown; defaultValue?: unknown }[] }[] }).configFiles ?? []) {
      for (const st of cfg.settings) {
        total++;
        if (st.defaultValue !== undefined && !sameValue(st.value, st.defaultValue)) changed++;
      }
    }
    return { total, changed };
  }, [mod]);
  const problems = useMemo(
    () => scanPack([mod as unknown as Parameters<typeof scanPack>[0][number]]).filter((i) => i.severity === "error").length,
    [mod]
  );

  return (
    <div
      onClick={onClick}
      className={`
        group cursor-pointer rounded-lg border transition-all duration-200
        ${isCompact ? "mx-2 my-1 p-2" : "mx-2 my-1.5 p-3"}
        ${
          isSelected
            ? "border-primary/50 bg-primary/10 shadow-lg "
            : "border-transparent bg-card/30 hover:border-primary/30 hover:bg-card/60 hover:shadow-md "
        }
      `}
    >
      <div className={`flex items-center ${isCompact ? "gap-2" : "gap-3"}`}>
        {mod.icon ? (
          <img
            src={mod.icon}
            alt={mod.name}
            className={`flex-shrink-0 rounded-lg shadow-md transition-transform duration-200 ${isCompact ? "h-8 w-8" : "h-10 w-10"}`}
            onError={(e) => {
              e.currentTarget.style.display = "none";
              e.currentTarget.nextElementSibling?.classList.remove("hidden");
            }}
          />
        ) : null}

        <div
          className={`hidden rounded-md bg-primary/15 text-center font-bold text-primary ${
            isCompact ? "flex h-8 w-8 items-center justify-center text-xs" : "flex h-10 w-10 items-center justify-center text-sm"
          }`}
        >
          {mod.name.substring(0, 2).toUpperCase()}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <h3
              className={`truncate font-semibold transition-colors duration-200 ${
                isCompact ? "text-xs" : "text-sm"
              } ${isSelected ? "text-primary" : "text-foreground group-hover:text-primary"}`}
            >
              {mod.name}
            </h3>
            {problems > 0 && (
              <span
                className="h-2 w-2 flex-shrink-0 rounded-full bg-amber-400"
                title={`${problems} setting${problems === 1 ? " has" : "s have"} a value outside the allowed range`}
              />
            )}
            {hasUpdate && (
              <span
                className="inline-flex flex-shrink-0 items-center rounded-full border border-orange-500/40 bg-orange-500/20 px-1.5 py-0.5 font-semibold leading-none text-orange-400"
                style={{ fontSize: "9px" }}
                title={`Update available: ${getUpdate(mod.modId)?.latestVersion}`}
              >
                Update
              </span>
            )}
          </div>
          {!isCompact && <p className="truncate text-xs text-muted-foreground">
              v{mod.version}
              {counts.total > 0 && ` · ${counts.total} setting${counts.total === 1 ? "" : "s"}`}
              {counts.changed > 0 && ` · ${counts.changed} changed`}
            </p>}
        </div>

        {isSelected && (
          <div
            className={`rounded-full bg-primary shadow-lg ${isCompact ? "h-2.5 w-2.5" : "h-3 w-3"}`}
          />
        )}
      </div>
    </div>
  );
});
