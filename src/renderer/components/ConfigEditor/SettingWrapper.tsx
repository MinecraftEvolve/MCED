import React from "react";
import { ConfigSetting } from "@/types/config.types";
import { BooleanInput } from "./BooleanInput";
import { SliderInput } from "./SliderInput";
import { TextInput } from "./TextInput";
import { DropdownInput } from "./DropdownInput";
import { ListInput } from "./ListInput";
import { CommentSection } from "./CommentSection";
import { isModified } from "./settingFilter";
import { validateSetting } from "@/services/validate";
import { Star, AlertTriangle } from "lucide-react";

interface SettingWrapperProps {
  setting: ConfigSetting;
  onChange: (value: unknown) => void;
  onAddComment: (settingKey: string, text: string) => void;
  onDeleteComment: (settingKey: string, commentId: string) => void;
  pinned?: boolean;
  onTogglePin?: (settingKey: string) => void;
}

export function SettingWrapper({
  setting,
  onChange,
  onAddComment,
  onDeleteComment,
  pinned = false,
  onTogglePin,
}: SettingWrapperProps) {
  const renderInput = () => {
    switch (setting.type) {
      case "boolean":
        return <BooleanInput setting={setting} onChange={onChange as (value: boolean) => void} />;

      case "integer":
      case "float":
      case "number":
      case "range":
        return <SliderInput setting={setting} onChange={onChange as (value: number) => void} />;

      case "enum":
        if (
          (setting.enumValues && setting.enumValues.length > 0) ||
          (setting.options && setting.options.length > 0)
        ) {
          return <DropdownInput setting={setting} onChange={onChange as (value: string) => void} />;
        }
        return <TextInput setting={setting} onChange={onChange as (value: string) => void} />;

      case "array":
        return <ListInput setting={setting} onChange={onChange as (value: unknown[]) => void} />;

      case "string":
      default:
        return <TextInput setting={setting} onChange={onChange as (value: string) => void} />;
    }
  };

  const modified = isModified(setting);
  // number/text/dropdown inputs already have their own reset link; boolean and list inputs don't
  const needsReset = modified && (setting.type === "boolean" || setting.type === "array");

  const problems = validateSetting(setting);

  return (
    <div className={`group relative setting-with-comments ${modified ? "border-l-2 border-primary/60 pl-3" : ""}`}>
      {modified && (
        <div className="flex items-center gap-2 mb-1 text-[11px] text-primary/80">
          <span className="px-1.5 py-0.5 rounded bg-primary/10">changed from default</span>
          {needsReset && (
            <button
              className="underline hover:text-primary"
              onClick={() => onChange(setting.defaultValue)}
            >
              reset ({Array.isArray(setting.defaultValue) ? `${setting.defaultValue.length} items` : String(setting.defaultValue)})
            </button>
          )}
        </div>
      )}
      {onTogglePin && (
        <button
          onClick={() => onTogglePin(setting.key)}
          title={pinned ? "Unpin this setting" : "Pin this setting (shows under the Pinned filter)"}
          className={`absolute right-0 top-0 p-1 transition-opacity ${
            pinned ? "text-yellow-400 opacity-100" : "text-muted-foreground opacity-0 group-hover:opacity-70 hover:!opacity-100"
          }`}
        >
          <Star size={14} fill={pinned ? "currentColor" : "none"} />
        </button>
      )}
      {renderInput()}
      {problems.length > 0 && (
        <div className="mt-1 flex items-center gap-1.5 text-xs text-orange-400">
          <AlertTriangle size={12} />
          {problems.join(" · ")}
        </div>
      )}
      <CommentSection
        comments={setting.userComments}
        onAddComment={(text) => onAddComment(setting.key, text)}
        onDeleteComment={(commentId) => onDeleteComment(setting.key, commentId)}
      />
    </div>
  );
}
