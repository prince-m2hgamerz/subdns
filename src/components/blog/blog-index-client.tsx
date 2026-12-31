"use client";

import { useMemo, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { ArrowRight, Calendar, Clock, Search } from "lucide-react";
import type { BlogPost } from "@/lib/blog";
import { getBlogCover, getReadMinutes } from "@/lib/blog";
import { Input } from "@/components/ui/input";
import { Reveal } from "@/components/motion/reveal";
import { cn } from "@/lib/utils";

const FEATURED_TAGS = ["All", "Guide", "DNS", "Security", "CLI", "API", "DevOps", "Cloudflare"] as const;

export function BlogIndexClient({
  posts,
  initialTag = "All",
}: {
  posts: BlogPost[];
  initialTag?: string;
}) {
  const [selectedTag, setSelectedTag] = useState<string>(initialTag || "All");
  const [query, setQuery] = useState("");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return posts.filter((post) => {
      const matchesTag =
        selectedTag === "All" ||
        post.tags.some((t) => t.toLowerCase() === selectedTag.toLowerCase());
      if (!matchesTag) return false;
      if (!q) return true;
      return (
        post.title.toLowerCase().includes(q) ||
        post.excerpt.toLowerCase().includes(q) ||
        post.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [posts, selectedTag, query]);

  const leadPost = filtered[0] ?? null;
  const gridPosts = filtered.slice(1);

  return (
    <div className="space-y-8 sm:space-y-10">
      {/* Filter & search controls */}
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div
          role="tablist"
          aria-label="Filter articles by topic"
          className="flex flex-wrap items-center gap-2"
        >
          {FEATURED_TAGS.map((tag) => {
            const active = selectedTag.toLowerCase() === tag.toLowerCase();
            return (
              <button
                key={tag}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setSelectedTag(tag)}
                className={cn(
                  "rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors",
                  active
                    ? "border-[#121317] bg-[#121317] text-white"
                    : "border-border bg-white/90 text-muted-foreground hover:border-border-strong hover:text-foreground",
                )}
              >
                {tag}
              </button>
            );
          })}
        </div>

        <div className="relative w-full md:w-72">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search articles..."
            aria-label="Search blog articles"
            className="h-10 rounded-full bg-white/90 pl-10 text-sm"
          />
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="agy-frosted-card rounded-3xl p-10 text-center">
          <p className="text-base font-medium text-foreground">No matching articles found</p>
          <p className="mt-1.5 text-sm text-muted-foreground">
            Try clearing your search or selecting another category pill.
          </p>
          <button
            type="button"
            onClick={() => {
              setSelectedTag("All");
              setQuery("");
            }}
            className="mt-4 inline-flex items-center rounded-full bg-primary px-4 py-2 text-xs font-medium text-primary-foreground"
          >
            Reset filters
          </button>
        </div>
      ) : (
        <>
          {/* Featured lead article */}
          {leadPost && (
            <Reveal>
              <article className="agy-frosted-card group overflow-hidden rounded-[24px] transition-all duration-200 hover:-translate-y-0.5 sm:rounded-[28px]">
                <div className="grid grid-cols-1 lg:grid-cols-[1.25fr_1fr]">
                  <Link
                    href={`/blog/${leadPost.slug}`}
                    className="relative block aspect-video w-full overflow-hidden border-b border-border/70 bg-surface lg:aspect-auto lg:min-h-[320px] lg:border-b-0 lg:border-r"
                  >
                    <Image
                      src={leadPost.image ?? getBlogCover(leadPost.slug)}
                      alt={leadPost.title}
                      fill
                      priority
                      sizes="(max-width: 1023px) 100vw, 55vw"
                      className="object-cover transition-transform duration-500 group-hover:scale-[1.02]"
                    />
                  </Link>

                  <div className="flex flex-col justify-between p-6 sm:p-8 lg:p-9">
                    <div>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                        <span className="rounded-full bg-[#bbe2ff]/60 px-2.5 py-0.5 font-medium text-[#1b4999]">
                          Featured
                        </span>
                        <span className="inline-flex items-center gap-1 font-mono text-subtle-foreground">
                          <Calendar className="h-3.5 w-3.5" />
                          <time dateTime={leadPost.date}>{leadPost.date}</time>
                        </span>
                        <span className="inline-flex items-center gap-1 text-subtle-foreground">
                          <Clock className="h-3.5 w-3.5" />
                          {getReadMinutes(leadPost.content)} min read
                        </span>
                      </div>

                      <h2 className="mt-4 text-2xl font-medium tracking-tight text-foreground sm:text-3xl">
                        <Link
                          href={`/blog/${leadPost.slug}`}
                          className="transition-colors group-hover:text-[#3186ff]"
                        >
                          {leadPost.title}
                        </Link>
                      </h2>

                      <p className="mt-3 text-sm leading-relaxed text-muted-foreground sm:text-base">
                        {leadPost.excerpt}
                      </p>

                      <div className="mt-4 flex flex-wrap gap-1.5">
                        {leadPost.tags.map((tag) => (
                          <span
                            key={tag}
                            className="rounded-full border border-border bg-white/80 px-2.5 py-0.5 text-[11px] font-medium text-foreground"
                          >
                            {tag}
                          </span>
                        ))}
                      </div>
                    </div>

                    <div className="mt-6 flex items-center justify-between border-t border-border/70 pt-4">
                      <span className="text-xs text-muted-foreground">{leadPost.author}</span>
                      <Link
                        href={`/blog/${leadPost.slug}`}
                        className="inline-flex items-center gap-1.5 text-sm font-medium text-foreground transition-colors group-hover:text-[#3186ff]"
                      >
                        Read article
                        <ArrowRight className="h-3.5 w-3.5 transition-transform duration-200 group-hover:translate-x-0.5" />
                      </Link>
                    </div>
                  </div>
                </div>
              </article>
            </Reveal>
          )}

          {/* Responsive multi-column grid */}
          {gridPosts.length > 0 && (
            <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {gridPosts.map((post) => (
                <article
                  key={post.slug}
                  className="agy-frosted-card group flex flex-col overflow-hidden rounded-[22px] transition-all duration-200 hover:-translate-y-0.5"
                >
                  <Link
                    href={`/blog/${post.slug}`}
                    className="relative block aspect-video w-full overflow-hidden border-b border-border/70 bg-surface"
                  >
                    <Image
                      src={post.image ?? getBlogCover(post.slug)}
                      alt={post.title}
                      fill
                      sizes="(max-width: 639px) 100vw, (max-width: 1023px) 50vw, 33vw"
                      className="object-cover transition-transform duration-500 group-hover:scale-[1.03]"
                    />
                  </Link>

                  <div className="flex flex-1 flex-col justify-between p-5 sm:p-6">
                    <div>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                        <span className="inline-flex items-center gap-1 font-mono text-subtle-foreground">
                          <Calendar className="h-3 w-3" />
                          <time dateTime={post.date}>{post.date}</time>
                        </span>
                        <span className="inline-flex items-center gap-1 text-subtle-foreground">
                          <Clock className="h-3 w-3" />
                          {getReadMinutes(post.content)} min
                        </span>
                      </div>

                      <h3 className="mt-3 text-lg font-medium leading-snug tracking-tight text-foreground transition-colors group-hover:text-[#3186ff]">
                        <Link href={`/blog/${post.slug}`}>{post.title}</Link>
                      </h3>

                      <p className="mt-2 line-clamp-3 text-sm leading-relaxed text-muted-foreground">
                        {post.excerpt}
                      </p>
                    </div>

                    <div className="mt-5 space-y-3 border-t border-border/70 pt-4">
                      <div className="flex flex-wrap gap-1.5">
                        {post.tags.slice(0, 3).map((tag) => (
                          <span
                            key={tag}
                            className="rounded-full border border-border bg-white/80 px-2 py-0.5 text-[11px] font-medium text-foreground"
                          >
                            {tag}
                          </span>
                        ))}
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-xs text-muted-foreground">{post.author}</span>
                        <Link
                          href={`/blog/${post.slug}`}
                          className="inline-flex items-center gap-1 text-xs font-medium text-foreground transition-colors group-hover:text-[#3186ff]"
                        >
                          Read article
                          <ArrowRight className="h-3 w-3 transition-transform duration-200 group-hover:translate-x-0.5" />
                        </Link>
                      </div>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
