"use client";

import { useRef } from "react";
import Image from "next/image";
import Link from "next/link";
import { ArrowRight, ChevronLeft, ChevronRight, Globe, Terminal, ShieldCheck, Code2, Cpu, Zap } from "lucide-react";
import { posts } from "@/lib/blog";
import { buttonVariants } from "@/components/ui/button";
import { Reveal } from "@/components/motion/reveal";

const COVER_STYLES = [
  {
    bg: "/images/gradients/ambient-1-light-4x5-1080.webp",
    dark: false,
    icon: Globe,
  },
  {
    bg: "/images/gradients/velocity-1-dark-4x5-1080.webp",
    dark: true,
    icon: Terminal,
  },
  {
    bg: "/images/gradients/velocity-1-light-4x5-1080.webp",
    dark: false,
    icon: ShieldCheck,
  },
  {
    bg: "/images/gradients/ambient-1-dark-4x5-1080.webp",
    dark: true,
    icon: Code2,
  },
  {
    bg: "/images/gradients/ambient-1-light-4x5-1080.webp",
    dark: false,
    icon: Zap,
  },
  {
    bg: "/images/gradients/velocity-1-dark-4x5-1080.webp",
    dark: true,
    icon: Cpu,
  },
];

export function LatestBlogs() {
  const trackRef = useRef<HTMLDivElement>(null);
  const featuredPosts = posts.slice(0, 6);

  const scrollTrack = (direction: -1 | 1) => {
    const el = trackRef.current;
    if (!el) return;
    const distance = Math.max(300, Math.floor(el.clientWidth * 0.72));
    el.scrollBy({ left: direction * distance, behavior: "smooth" });
  };

  return (
    <section
      aria-labelledby="latest-blogs-heading"
      className="border-t border-border/80 py-16 sm:py-22 lg:py-26"
    >
      <div className="mx-auto max-w-[1440px] px-4 sm:px-6 lg:px-12">
        <Reveal className="flex flex-wrap items-center justify-between gap-4">
          <h2
            id="latest-blogs-heading"
            className="text-3xl font-medium tracking-[-0.02em] text-foreground sm:text-4xl"
          >
            Latest blogs
          </h2>

          <Link href="/blog" className={buttonVariants({ variant: "secondary" })}>
            View all blogs
          </Link>
        </Reveal>

        {/* Horizontal snap-scroll article strip matching Antigravity's landing-latest-blogs */}
        <div
          ref={trackRef}
          role="region"
          aria-label="Latest Blogs"
          className="mt-10 grid grid-flow-col auto-cols-[84%] snap-x snap-mandatory gap-6 overflow-x-auto pb-4 sm:auto-cols-[46%] lg:auto-cols-[31%] [&::-webkit-scrollbar]:hidden"
          style={{ scrollbarWidth: "none" }}
        >
          {featuredPosts.map((post, idx) => {
            const cover = COVER_STYLES[idx % COVER_STYLES.length];
            const Icon = cover.icon;
            return (
              <article
                key={post.slug}
                className="group relative flex snap-start flex-col pr-2 lg:not-last:border-r lg:not-last:border-[#212226]/10 lg:not-last:pr-6"
              >
                {/* Antigravity square image artwork header */}
                <Link
                  href={`/blog/${post.slug}`}
                  className="relative mb-5 block aspect-square w-full overflow-hidden rounded-[18px] border border-[#0f173a]/10 bg-surface"
                >
                  <Image
                    src={cover.bg}
                    alt=""
                    fill
                    sizes="(max-width: 639px) 84vw, (max-width: 1023px) 46vw, 31vw"
                    className="object-cover transition-transform duration-500 group-hover:scale-[1.03]"
                  />
                  <div
                    className={
                      cover.dark
                        ? "absolute inset-0 flex flex-col justify-between bg-gradient-to-t from-[#0b1024]/70 via-[#0b1024]/20 to-transparent p-5 text-white"
                        : "absolute inset-0 flex flex-col justify-between bg-gradient-to-t from-white/55 via-white/10 to-transparent p-5 text-[#121317]"
                    }
                  >
                    <span
                      className={
                        cover.dark
                          ? "inline-flex w-fit items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-3 py-1 text-xs font-medium backdrop-blur-md"
                          : "inline-flex w-fit items-center gap-1.5 rounded-full border border-[#0f173a]/15 bg-white/80 px-3 py-1 text-xs font-medium backdrop-blur-md"
                      }
                    >
                      <Icon className="h-3.5 w-3.5 text-[#3186ff]" />
                      {post.tags[0] ?? "Engineering"}
                    </span>
                    <span
                      className={
                        cover.dark
                          ? "font-mono text-xs text-white/80"
                          : "font-mono text-xs text-[#121317]/75"
                      }
                    >
                      subdns.m2hio.in/blog
                    </span>
                  </div>
                </Link>

                <div className="flex flex-1 flex-col justify-between">
                  <div>
                    <h3 className="text-lg font-medium leading-snug tracking-tight text-foreground transition-colors group-hover:text-[#3186ff] sm:text-xl">
                      <Link href={`/blog/${post.slug}`}>{post.title}</Link>
                    </h3>
                  </div>

                  <div className="mt-4">
                    <div className="flex items-center gap-4 text-xs text-muted-foreground">
                      <time dateTime={post.date}>
                        {new Date(post.date).toLocaleDateString("en-US", {
                          month: "short",
                          day: "numeric",
                          year: "numeric",
                        })}
                      </time>
                      <span>{post.tags[0] ?? "Product"}</span>
                    </div>

                    <Link
                      href={`/blog/${post.slug}`}
                      className="mt-2.5 inline-flex items-center gap-1 text-sm font-medium text-foreground transition-colors group-hover:text-[#3186ff]"
                    >
                      Read blog
                      <ArrowRight className="h-3.5 w-3.5 transition-transform duration-200 group-hover:translate-x-0.5" />
                    </Link>
                  </div>
                </div>
              </article>
            );
          })}
        </div>

        {/* Antigravity slider-controls-container */}
        <div className="mt-5 flex items-center gap-2">
          <button
            type="button"
            onClick={() => scrollTrack(-1)}
            aria-label="Scroll previous blog posts"
            className="flex h-9 w-9 items-center justify-center rounded-full border border-[#0f173a]/55 bg-white text-foreground transition-colors hover:border-foreground hover:bg-[#0f173a]/5"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => scrollTrack(1)}
            aria-label="Scroll next blog posts"
            className="flex h-9 w-9 items-center justify-center rounded-full border border-[#0f173a]/55 bg-white text-foreground transition-colors hover:border-foreground hover:bg-[#0f173a]/5"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </div>
    </section>
  );
}
