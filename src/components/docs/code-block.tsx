"use client";

import { useState } from "react";
import { Check, Copy, Terminal } from "lucide-react";
import { cn } from "@/lib/utils";

interface CodeBlockProps {
  code: string;
  language?: string;
  filename?: string;
  className?: string;
}

export function CodeBlock({
  code,
  language = "bash",
  filename,
  className,
}: CodeBlockProps) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code.trimEnd());
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div
      className={cn(
        "group my-4 overflow-hidden rounded-2xl border border-border bg-surface/90 shadow-sm",
        className,
      )}
    >
      <div className="flex items-center justify-between gap-3 border-b border-border/80 bg-background/70 px-3.5 py-2 text-xs text-muted-foreground">
        <div className="flex min-w-0 items-center gap-2 font-mono">
          <Terminal className="h-3.5 w-3.5 shrink-0 text-[#3186ff]" />
          <span className="truncate font-medium text-foreground/85">
            {filename || language}
          </span>
        </div>
        <button
          type="button"
          onClick={handleCopy}
          aria-label="Copy code snippet"
          className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-border bg-card px-2.5 py-1 text-[11px] font-medium text-foreground transition-colors hover:bg-secondary"
        >
          {copied ? (
            <>
              <Check className="h-3 w-3 text-success" />
              <span>Copied</span>
            </>
          ) : (
            <>
              <Copy className="h-3 w-3" />
              <span>Copy</span>
            </>
          )}
        </button>
      </div>
      <div className="overflow-x-auto p-4">
        <pre className="m-0 font-mono text-[13px] leading-relaxed text-foreground">
          <code>{code.trimEnd()}</code>
        </pre>
      </div>
    </div>
  );
}
