"use client";

import { useToast } from "./use-toast";
import { cn } from "@/lib/utils";
import { CheckCircle2, AlertCircle, Info, X } from "lucide-react";

export function Toaster() {
  const { toasts, dismiss } = useToast();

  return (
    <div
      aria-live="polite"
      className="fixed bottom-4 right-4 z-[100] flex max-h-screen w-[calc(100%-2rem)] flex-col-reverse gap-2 sm:max-w-sm"
    >
      {toasts.map((t) => {
        const Icon =
          t.variant === "destructive"
            ? AlertCircle
            : t.variant === "success"
              ? CheckCircle2
              : Info;

        return (
          <div
            key={t.id}
            role="status"
            className={cn(
              "pointer-events-auto flex items-start gap-3 rounded-2xl border bg-card p-4 text-card-foreground shadow-lg transition-all animate-in",
              t.variant === "destructive"
                ? "border-danger/30 bg-danger-muted text-danger"
                : t.variant === "success"
                  ? "border-success/30 bg-success-muted text-success"
                  : "border-border bg-card text-foreground",
            )}
          >
            <Icon className="mt-0.5 h-4 w-4 shrink-0" />
            <div className="flex-1 min-w-0">
              {t.title && <p className="text-sm font-medium text-foreground">{t.title}</p>}
              {t.description && (
                <p className="mt-0.5 text-sm text-muted-foreground">{t.description}</p>
              )}
            </div>
            <button
              type="button"
              onClick={() => dismiss(t.id)}
              aria-label="Dismiss notification"
              className="rounded-full p-1 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
