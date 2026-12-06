import React, { useState } from "react";
import { Copy, Check, Code } from "lucide-react";

interface CodePreviewProps {
  code: string;
  language?: "javascript" | "json";
  title?: string;
}

export const CodePreview: React.FC<CodePreviewProps> = ({
  code,
  language = "javascript",
  title = "Generated Code",
}) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    await navigator.clipboard.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  // Single-pass tokenizer. Every piece of source text is HTML-escaped before it is wrapped in a
  // span, so untrusted content (item names from mod jars, user input) can never inject markup.
  const escapeHtml = (t: string) =>
    t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

  const highlightCode = (text: string, lang: string) => {
    const span = (cls: string, t: string) => `<span class="${cls}">${escapeHtml(t)}</span>`;
    if (lang === "javascript") {
      const re =
        /(\/\/[^\n]*|\/\*[\s\S]*?\*\/)|("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*')|\b(const|let|var|function|return|if|else|for|while|of)\b|\b(recipes|shaped|shapeless|smelting|blasting|smoking)\b|(ServerEvents\.|event\.|Item\.|Ingredient\.)|\b(\d+)\b/g;
      let out = "";
      let last = 0;
      for (const m of text.matchAll(re)) {
        out += escapeHtml(text.slice(last, m.index));
        const cls = m[1]
          ? "text-muted-foreground"
          : m[2]
            ? "text-yellow-400"
            : m[3]
              ? "text-purple-400"
              : m[4]
                ? "text-green-400"
                : m[5]
                  ? "text-blue-400"
                  : "text-orange-400";
        out += span(cls, m[0]);
        last = m.index! + m[0].length;
      }
      return out + escapeHtml(text.slice(last));
    } else if (lang === "json") {
      const re = /("(?:[^"\\\n]|\\.)*")(\s*:)?|\b(true|false|null)\b|(-?\b\d+(?:\.\d+)?\b)/g;
      let out = "";
      let last = 0;
      for (const m of text.matchAll(re)) {
        out += escapeHtml(text.slice(last, m.index));
        if (m[1]) {
          out += span(m[2] ? "text-blue-400" : "text-yellow-400", m[1]) + escapeHtml(m[2] ?? "");
        } else if (m[3]) {
          out += span("text-purple-400", m[3]);
        } else {
          out += span("text-orange-400", m[4]);
        }
        last = m.index! + m[0].length;
      }
      return out + escapeHtml(text.slice(last));
    }
    return escapeHtml(text);
  };

  return (
    <div className="bg-background rounded-lg border border-primary/20 overflow-hidden">
      <div className="flex items-center justify-between px-4 py-2 bg-muted border-b border-primary/20">
        <div className="flex items-center gap-2 text-foreground">
          <Code className="w-4 h-4" />
          <span className="text-sm font-medium">{title}</span>
          <span className="text-xs text-muted-foreground">({language})</span>
        </div>
        <button
          onClick={handleCopy}
          className="flex items-center gap-1 px-2 py-1 text-xs bg-secondary hover:bg-secondary/80 text-foreground rounded transition-colors"
        >
          {copied ? (
            <>
              <Check className="w-3 h-3" />
              Copied!
            </>
          ) : (
            <>
              <Copy className="w-3 h-3" />
              Copy
            </>
          )}
        </button>
      </div>
      <div className="p-4 overflow-x-auto bg-muted/30">
        <pre className="text-sm font-mono text-foreground">
          <code
            dangerouslySetInnerHTML={{
              __html: highlightCode(code, language),
            }}
          />
        </pre>
      </div>
    </div>
  );
};
