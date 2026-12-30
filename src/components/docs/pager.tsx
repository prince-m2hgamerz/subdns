"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { getPrevNextDoc } from "@/lib/docs-nav";

export function DocsPager() {
  const pathname = usePathname();
  const { prev, next } = getPrevNextDoc(pathname);

  if (!prev && !next) return null;

  return (
    <nav
      aria-label="Documentation pagination"
      className="mt-12 grid grid-cols-1 gap-3 border-t border-border pt-8 sm:grid-cols-2"
    >
      {prev ? (
        <Link
          href={prev.href}
          className="agy-secondary-tile group flex items-center gap-3 rounded-2xl p-4"
        >
          <ArrowLeft className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:-translate-x-0.5 group-hover:text-foreground" />
          <div className="min-w-0">
            <span className="block text-[11px] uppercase tracking-wider text-muted-foreground">
              Previous
            </span>
            <span className="block truncate text-sm font-medium text-foreground">
              {prev.title}
            </span>
          </div>
        </Link>
      ) : (
        <div className="hidden sm:block" />
      )}

      {next && (
        <Link
          href={next.href}
          className="agy-secondary-tile group flex items-center justify-between gap-3 rounded-2xl p-4 text-right sm:justify-end"
        >
          <div className="min-w-0">
            <span className="block text-[11px] uppercase tracking-wider text-muted-foreground">
              Next
            </span>
            <span className="block truncate text-sm font-medium text-foreground">
              {next.title}
            </span>
          </div>
          <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-foreground" />
        </Link>
      )}
    </nav>
  );
}
