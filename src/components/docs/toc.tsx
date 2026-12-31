"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { ChevronDown, List } from "lucide-react";
import { cn } from "@/lib/utils";

interface HeadingItem {
  key: string;
  id: string;
  text: string;
  level: number;
}

function useArticleHeadings() {
  const pathname = usePathname();
  const [headings, setHeadings] = useState<HeadingItem[]>([]);
  const [activeId, setActiveId] = useState<string>("");

  useEffect(() => {
    const collect = () => {
      const container = document.getElementById("docs-article-content");
      if (!container) return;
      const nodes = Array.from(
        container.querySelectorAll("h2[id], h3[id]"),
      ) as HTMLElement[];

      const seen = new Map<string, number>();
      const list: HeadingItem[] = nodes.map((el) => {
        const count = (seen.get(el.id) ?? 0) + 1;
        seen.set(el.id, count);
        return {
          key: count === 1 ? el.id : `${el.id}-${count}`,
          id: el.id,
          text: (el.textContent || "")
            .replace(/\s*#+\s*$/, "")
            .replace(/^#+\s*/, "")
            .trim(),
          level: Number(el.tagName.replace("H", "")),
        };
      });
      setHeadings(list);
      if (list.length > 0) setActiveId(list[0].id);
    };

    const raf = requestAnimationFrame(collect);

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.find((e) => e.isIntersecting);
        if (visible?.target.id) {
          setActiveId(visible.target.id);
        }
      },
      { rootMargin: "-90px 0px -65% 0px", threshold: 0.1 },
    );

    const timer = setTimeout(() => {
      const container = document.getElementById("docs-article-content");
      if (!container) return;
      container
        .querySelectorAll("h2[id], h3[id]")
        .forEach((el) => observer.observe(el));
    }, 80);

    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(timer);
      observer.disconnect();
    };
  }, [pathname]);

  return { headings, activeId, setActiveId };
}

export function DocsToc() {
  const { headings, activeId, setActiveId } = useArticleHeadings();

  if (headings.length === 0) return null;

  return (
    <aside
      aria-label="On this page"
      className="hidden w-56 shrink-0 pl-4 xl:block"
    >
      <div className="sticky top-20 max-h-[calc(100dvh-6rem)] overflow-y-auto pb-8">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-subtle-foreground">
          On this page
        </p>
        <ul className="mt-3 space-y-1.5 border-l border-border">
          {headings.map((h) => {
            const active = activeId === h.id;
            return (
              <li key={h.key}>
                <a
                  href={`#${h.id}`}
                  onClick={() => setActiveId(h.id)}
                  className={cn(
                    "-ml-px block border-l-2 py-1 text-[13px] leading-snug transition-colors",
                    h.level === 3 ? "pl-6" : "pl-3.5",
                    active
                      ? "border-[#3186ff] font-medium text-foreground"
                      : "border-transparent text-muted-foreground hover:border-border-strong hover:text-foreground",
                  )}
                >
                  {h.text}
                </a>
              </li>
            );
          })}
        </ul>
      </div>
    </aside>
  );
}

export function DocsMobileToc() {
  const { headings, setActiveId } = useArticleHeadings();
  const [open, setOpen] = useState(false);

  if (headings.length === 0) return null;

  return (
    <div className="mb-6 rounded-2xl border border-border bg-surface/80 xl:hidden">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center justify-between px-4 py-3 text-left text-xs font-medium text-foreground"
      >
        <span className="inline-flex items-center gap-2">
          <List className="h-3.5 w-3.5 text-[#3186ff]" />
          On this page ({headings.length})
        </span>
        <ChevronDown
          className={cn(
            "h-4 w-4 text-muted-foreground transition-transform duration-200",
            open && "rotate-180",
          )}
        />
      </button>
      {open && (
        <ul className="space-y-1 border-t border-border/80 px-3 py-2.5">
          {headings.map((h) => (
            <li key={h.key}>
              <a
                href={`#${h.id}`}
                onClick={() => {
                  setActiveId(h.id);
                  setOpen(false);
                }}
                className={cn(
                  "block rounded-lg px-2 py-1.5 text-xs text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground",
                  h.level === 3 && "pl-5",
                )}
              >
                {h.text}
              </a>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
