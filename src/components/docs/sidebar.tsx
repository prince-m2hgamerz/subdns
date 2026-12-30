"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { BookOpen, ChevronDown, X } from "lucide-react";
import { DOCS_NAV_GROUPS, FLAT_DOCS_NAV } from "@/lib/docs-nav";
import { cn } from "@/lib/utils";

export function DocsSidebar() {
  const pathname = usePathname();

  return (
    <aside
      aria-label="Documentation navigation"
      className="hidden w-64 shrink-0 border-r border-border/80 pr-5 lg:block"
    >
      <div className="sticky top-20 max-h-[calc(100dvh-6rem)] space-y-6 overflow-y-auto pb-8 pr-1">
        {DOCS_NAV_GROUPS.map((group) => (
          <div key={group.title}>
            <h3 className="px-3 text-[11px] font-semibold uppercase tracking-wider text-subtle-foreground">
              {group.title}
            </h3>
            <ul className="mt-2 space-y-0.5">
              {group.items.map((item) => {
                const active = pathname === item.href;
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      className={cn(
                        "flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-[13px] font-medium transition-colors",
                        active
                          ? "bg-[#bbe2ff]/45 text-foreground"
                          : "text-muted-foreground hover:bg-surface hover:text-foreground",
                      )}
                    >
                      <span className="truncate">{item.title}</span>
                      {item.badge && (
                        <span className="shrink-0 rounded-full bg-secondary px-2 py-0.5 text-[10px] font-semibold text-[#3186ff]">
                          {item.badge}
                        </span>
                      )}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>
    </aside>
  );
}

export function DocsMobileNav() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const prefersReduced = useReducedMotion();

  const currentItem =
    FLAT_DOCS_NAV.find((i) => i.href === pathname) ?? FLAT_DOCS_NAV[0];

  return (
    <div className="sticky top-14 z-30 border-b border-border bg-background/92 backdrop-blur-lg lg:hidden">
      <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
        <div className="flex min-w-0 items-center gap-2 text-xs">
          <BookOpen className="h-4 w-4 shrink-0 text-[#3186ff]" />
          <span className="shrink-0 text-muted-foreground">Docs</span>
          <span className="text-muted-foreground">/</span>
          <span className="truncate font-medium text-foreground">
            {currentItem.title}
          </span>
        </div>

        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-label="Toggle documentation menu"
          className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-border bg-surface px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-secondary"
        >
          <span>{open ? "Close" : "Menu"}</span>
          {open ? (
            <X className="h-3.5 w-3.5" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5" />
          )}
        </button>
      </div>

      <AnimatePresence>
        {open && (
          <motion.nav
            aria-label="Mobile documentation navigation"
            initial={prefersReduced ? false : { opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={prefersReduced ? { opacity: 0 } : { opacity: 0, height: 0 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            className="max-h-[70dvh] overflow-y-auto border-t border-border bg-background px-4 py-4 sm:px-6"
          >
            <div className="space-y-5">
              {DOCS_NAV_GROUPS.map((group) => (
                <div key={group.title}>
                  <p className="px-2 text-[11px] font-semibold uppercase tracking-wider text-subtle-foreground">
                    {group.title}
                  </p>
                  <div className="mt-1.5 grid grid-cols-1 gap-1 sm:grid-cols-2">
                    {group.items.map((item) => {
                      const active = pathname === item.href;
                      return (
                        <Link
                          key={item.href}
                          href={item.href}
                          onClick={() => setOpen(false)}
                          className={cn(
                            "flex items-center justify-between rounded-xl px-3 py-2 text-sm transition-colors",
                            active
                              ? "bg-[#bbe2ff]/45 font-medium text-foreground"
                              : "text-muted-foreground hover:bg-surface hover:text-foreground",
                          )}
                        >
                          <span className="truncate">{item.title}</span>
                          {item.badge && (
                            <span className="ml-2 shrink-0 rounded-full bg-secondary px-2 py-0.5 text-[10px] font-semibold text-[#3186ff]">
                              {item.badge}
                            </span>
                          )}
                        </Link>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </motion.nav>
        )}
      </AnimatePresence>
    </div>
  );
}
