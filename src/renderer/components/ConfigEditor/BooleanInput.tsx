import React from "react";
import { ConfigSetting } from "@/types/config.types";

interface BooleanInputProps {
  setting: ConfigSetting;
  onChange: (value: boolean) => void;
}

export function BooleanInput({ setting, onChange }: BooleanInputProps) {
  const value = setting.value as boolean;

  return (
    <div className="flex items-center justify-between py-3 border-b border-primary/20">
      <div className="flex-1">
        <label className="font-medium text-sm" title={setting.label ? setting.key : undefined}>{setting.label ?? setting.key}</label>
        {setting.description && (
          <p className="text-xs text-muted-foreground mt-1">{setting.description}</p>
        )}
      </div>

      <button
        onClick={() => onChange(!value)}
        className={`
          relative inline-flex h-6 w-11 items-center rounded-full transition-colors border-2
          ${value 
            ? "bg-purple-600 border-purple-500 shadow-lg shadow-purple-500/50" 
            : "bg-gray-300 dark:bg-gray-700 border-purple-500"}
        `}
      >
        <span
          className={`
            inline-block h-4 w-4 transform rounded-full transition-transform shadow-lg
            ${value ? "translate-x-6 bg-white" : "translate-x-1 bg-white dark:bg-gray-200"}
          `}
        />
      </button>
    </div>
  );
}
