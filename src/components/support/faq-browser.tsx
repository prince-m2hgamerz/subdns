"use client";

import * as React from "react";
import Link from "next/link";
import { ChevronDown, HelpCircle, Search, ArrowRight } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { SUPPORT_FAQS, SUPPORT_CATEGORY_LABELS, type SupportCategory } from "@/lib/support";
import { cn } from "@/lib/utils";

interface FaqBrowserProps {
  title?: string;
  description?: string;
  actionHref?: string;
  actionLabel?: string;
  onSelectCategory?: (category: SupportCategory) => void;
  className?: string;
}

export function FaqBrowser({
  title = "Frequently Asked Questions",
  description = "Quick answers covering billing, DNS propagation, custom domains, API keys, and verification.",
  actionHref,
  actionLabel = "Open a support ticket",
  onSelectCategory,
  className,
}: FaqBrowserProps) {
  const [query, setQuery] = React.useState("");
  const [activeCategory, setActiveCategory] = React.useState<"ALL" | SupportCategory>("ALL");
  const [openId, setOpenId] = React.useState<string | null>(SUPPORT_FAQS[0]?.id ?? null);

  const categories = React.useMemo(
    () => Object.entries(SUPPORT_CATEGORY_LABELS) as [SupportCategory, string][],
    [],
  );

  const filteredFaqs = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    return SUPPORT_FAQS.filter((item) => {
      if (activeCategory !== "ALL" && item.category !== activeCategory) return false;
      if (!q) return true;
      return (
        item.question.toLowerCase().includes(q) ||
        item.answer.toLowerCase().includes(q) ||
        (SUPPORT_CATEGORY_LABELS[item.category] || "").toLowerCase().includes(q)
      );
    });
  }, [activeCategory, query]);

  return (
    <div className={cn("space-y-6", className)}>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="inline-flex items-center gap-1.5 text-xs font-medium uppercase tracking-wider text-muted-foreground">
            <HelpCircle className="h-3.5 w-3.5" />
            Knowledge Base
          </div>
          <h2 className="mt-1.5 text-xl font-medium tracking-tight text-foreground sm:text-2xl">
            {title}
          </h2>
          <p className="mt-1 text-sm text-muted-foreground max-w-2xl">{description}</p>
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search FAQs..."
            aria-label="Search FAQs"
            className="pl-9"
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setActiveCategory("ALL")}
          className={cn(
            "rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors cursor-pointer",
            activeCategory === "ALL"
              ? "bg-primary text-primary-foreground"
              : "border border-border bg-surface text-muted-foreground hover:bg-secondary hover:text-foreground",
          )}
        >
          All ({SUPPORT_FAQS.length})
        </button>
        {categories.map(([key, label]) => {
          const count = SUPPORT_FAQS.filter((f) => f.category === key).length;
          if (count === 0) return null;
          return (
            <button
              key={key}
              type="button"
              onClick={() => {
                setActiveCategory(key);
                onSelectCategory?.(key);
              }}
              className={cn(
                "rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors cursor-pointer",
                activeCategory === key
                  ? "bg-primary text-primary-foreground"
                  : "border border-border bg-surface text-muted-foreground hover:bg-secondary hover:text-foreground",
              )}
            >
              {label} ({count})
            </button>
          );
        })}
      </div>

      {filteredFaqs.length === 0 ? (
        <div className="rounded-2xl border border-border bg-surface p-8 text-center">
          <p className="text-sm font-medium text-foreground">No FAQ entries match your search.</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Try clearing your search filter or submit a support ticket directly.
          </p>
          {actionHref && (
            <Link href={actionHref} className="mt-4 inline-block">
              <Button variant="primary" size="sm">
                {actionLabel}
                <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            </Link>
          )}
        </div>
      ) : (
        <div className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
          {filteredFaqs.map((faq) => {
            const isOpen = openId === faq.id;
            return (
              <div key={faq.id} className="transition-colors">
                <button
                  type="button"
                  aria-expanded={isOpen}
                  aria-controls={`faq-panel-${faq.id}`}
                  onClick={() => setOpenId(isOpen ? null : faq.id)}
                  className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left hover:bg-surface-subtle/60 cursor-pointer"
                >
                  <div className="min-w-0 space-y-1">
                    <span className="inline-block rounded-full bg-surface-subtle px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                      {SUPPORT_CATEGORY_LABELS[faq.category]}
                    </span>
                    <p className="text-sm font-medium text-foreground sm:text-[15px]">
                      {faq.question}
                    </p>
                  </div>
                  <ChevronDown
                    className={cn(
                      "h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-200",
                      isOpen && "rotate-180 text-foreground",
                    )}
                  />
                </button>
                {isOpen && (
                  <div
                    id={`faq-panel-${faq.id}`}
                    className="border-t border-border/60 bg-surface-subtle/40 px-5 py-4 text-sm leading-relaxed text-muted-foreground"
                  >
                    {faq.answer}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {actionHref && (
        <div className="flex flex-col items-start justify-between gap-3 rounded-2xl border border-border bg-surface p-5 sm:flex-row sm:items-center">
          <div>
            <p className="text-sm font-medium text-foreground">Still need personalized assistance?</p>
            <p className="text-xs text-muted-foreground mt-0.5">
              Attach screenshots, DNS logs, or billing receipts so our team resolves your request fast.
            </p>
          </div>
          <Link href={actionHref}>
            <Button variant="primary" size="sm">
              {actionLabel}
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          </Link>
        </div>
      )}
    </div>
  );
}
