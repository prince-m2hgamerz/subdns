"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { motion, useReducedMotion, useScroll, useTransform } from "framer-motion";
import { ArrowRight, X } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";

const EASE_OUT: [number, number, number, number] = [0.22, 1, 0.36, 1];

export function Hero() {
  const prefersReduced = useReducedMotion();
  const [eyebrowDismissed, setEyebrowDismissed] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const heroRef = useRef<HTMLElement>(null);

  const { scrollYProgress } = useScroll({
    target: heroRef,
    offset: ["start start", "end start"],
  });

  const frameScale = useTransform(scrollYProgress, [0, 0.85], [1, 0.96]);
  const frameY = useTransform(scrollYProgress, [0, 0.85], [0, -14]);

  useEffect(() => {
    if (prefersReduced) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let animId = 0;
    let width = 0;
    let height = 0;

    interface Particle {
      x: number;
      y: number;
      vx: number;
      vy: number;
      r: number;
      alpha: number;
    }

    const particles: Particle[] = [];

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      width = rect.width;
      height = rect.height;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const seed = () => {
      particles.length = 0;
      const count = width < 640 ? 22 : 42;
      for (let i = 0; i < count; i++) {
        particles.push({
          x: Math.random() * width,
          y: Math.random() * height,
          vx: (Math.random() - 0.5) * 0.25,
          vy: (Math.random() - 0.5) * 0.2,
          r: 1.2 + Math.random() * 1.8,
          alpha: 0.14 + Math.random() * 0.28,
        });
      }
    };

    resize();
    seed();

    const onResize = () => {
      resize();
      seed();
    };
    window.addEventListener("resize", onResize);

    const draw = () => {
      ctx.clearRect(0, 0, width, height);
      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        p.x += p.vx;
        p.y += p.vy;
        if (p.x < 0) p.x = width;
        if (p.x > width) p.x = 0;
        if (p.y < 0) p.y = height;
        if (p.y > height) p.y = 0;

        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(49, 134, 255, ${p.alpha})`;
        ctx.fill();
      }
      animId = requestAnimationFrame(draw);
    };

    animId = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(animId);
      window.removeEventListener("resize", onResize);
    };
  }, [prefersReduced]);

  return (
    <section
      ref={heroRef}
      className="relative overflow-hidden pb-16 pt-24 sm:pb-24 sm:pt-28 lg:pb-28 lg:pt-32"
    >
      {/* Antigravity-inspired ambient sky gradient backdrop */}
      <div aria-hidden="true" className="hero-ambient">
        <picture className="hero-ambient-plate">
          <source
            type="image/avif"
            media="(orientation: portrait) and (max-width: 768px)"
            srcSet="/images/gradients/ambient-1-light-4x5-1080.avif"
          />
          <source
            type="image/webp"
            media="(orientation: portrait) and (max-width: 768px)"
            srcSet="/images/gradients/ambient-1-light-4x5-1080.webp"
          />
          <source
            type="image/avif"
            srcSet="/images/gradients/ambient-1-light-16x9-1280.avif 1280w, /images/gradients/ambient-1-light-16x9-2560.avif 2560w"
            sizes="100vw"
          />
          <img
            src="/images/gradients/ambient-1-light-16x9-1280.webp"
            srcSet="/images/gradients/ambient-1-light-16x9-1280.webp 1280w, /images/gradients/ambient-1-light-16x9-2560.webp 2560w"
            sizes="100vw"
            alt=""
            className="hero-ambient-img"
            decoding="async"
          />
        </picture>
      </div>
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 -z-10 h-full w-full opacity-70"
      />

      <div className="mx-auto max-w-[1440px] px-4 sm:px-6 lg:px-12">
        <div className="mx-auto flex max-w-4xl flex-col items-center text-center">
          {/* Dismissible announcement eyebrow pill */}
          {!eyebrowDismissed && (
            <motion.div
              initial={prefersReduced ? false : { opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.45, ease: EASE_OUT }}
              className="mb-7 inline-flex max-w-full items-center gap-1 rounded-full border border-[#bbe2ff]/90 bg-white/85 p-1 pr-2 shadow-[0_6px_20px_-10px_rgba(49,134,255,0.28)] backdrop-blur-md"
            >
              <Link
                href="/changelog"
                className="group inline-flex min-w-0 items-center gap-2 rounded-full px-2.5 py-1 text-xs font-medium text-foreground sm:text-[13px]"
              >
                <span className="inline-flex h-2 w-2 shrink-0 rounded-full bg-[#3186ff] shadow-[0_0_0_3px_rgba(49,134,255,0.22)]" />
                <span className="shrink-0 font-semibold text-[#3186ff]">
                  New
                </span>
                <span className="truncate text-muted-foreground transition-colors group-hover:text-foreground">
                  SubDNS CLI &amp; REST API for instant m2hio.in subdomains
                </span>
                <ArrowRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform duration-200 group-hover:translate-x-0.5 group-hover:text-foreground" />
              </Link>
              <button
                type="button"
                onClick={() => setEyebrowDismissed(true)}
                aria-label="Dismiss announcement"
                className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
              >
                <X className="h-3 w-3" />
              </button>
            </motion.div>
          )}

          {/* Main hero headline */}
          <motion.h1
            initial={prefersReduced ? false : { opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.55, delay: 0.05, ease: EASE_OUT }}
            className="text-balance font-medium tracking-[-0.025em] text-foreground text-[clamp(2.25rem,5vw,5rem)] leading-[1.03]"
          >
            Claim your corner of the internet in seconds
          </motion.h1>

          <motion.p
            initial={prefersReduced ? false : { opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.55, delay: 0.12, ease: EASE_OUT }}
            className="mt-5 max-w-2xl text-pretty text-base leading-relaxed text-muted-foreground sm:text-lg"
          >
            Free developer subdomains on{" "}
            <code className="rounded-md bg-secondary px-1.5 py-0.5 font-mono text-[0.9em] text-foreground">
              m2hio.in
            </code>{" "}
            with full DNS record control, Cloudflare proxy, automatic SSL, CLI,
            and REST API.
          </motion.p>

          {/* CTA pill buttons */}
          <motion.div
            initial={prefersReduced ? false : { opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, delay: 0.18, ease: EASE_OUT }}
            className="mt-8 flex w-full flex-col items-stretch justify-center gap-3 sm:w-auto sm:flex-row sm:items-center"
          >
            <Link
              href="/auth/register"
              className={buttonVariants({
                variant: "primary",
                size: "lg",
                className: "w-full sm:w-auto",
              })}
            >
              Claim your subdomain
              <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              href="/docs"
              className={buttonVariants({
                variant: "secondary",
                size: "lg",
                className: "w-full sm:w-auto",
              })}
            >
              Read the docs
            </Link>
          </motion.div>
        </div>

        {/* Frameless Antigravity-style dashboard showcase still */}
        <motion.div
          style={
            prefersReduced
              ? undefined
              : { scale: frameScale, y: frameY }
          }
          initial={prefersReduced ? false : { opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.65, delay: 0.24, ease: EASE_OUT }}
          className="mx-auto mt-12 max-w-[960px] sm:mt-14"
        >
          <div className="overflow-hidden rounded-[20px] bg-[#0d1017] shadow-[0_0_0_1px_rgba(15,23,58,0.14),0_24px_64px_-16px_rgba(15,23,58,0.24),0_8px_24px_-8px_rgba(15,23,58,0.12)] sm:rounded-[24px]">
            <Image
              src="/images/dashboard-preview-dark.png"
              alt="SubDNS Dashboard showing active subdomains, DNS record configuration, and edge proxy controls"
              width={1440}
              height={900}
              priority
              className="block h-auto w-full"
            />
          </div>

          <div className="mt-6 flex items-center justify-center gap-6 text-sm text-muted-foreground">
            <Link
              href="/demo"
              className="inline-flex items-center gap-1.5 font-medium transition-colors hover:text-foreground"
            >
              Try the interactive demo
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
            <span className="h-3.5 w-px bg-border" aria-hidden="true" />
            <Link
              href="/verify"
              className="inline-flex items-center gap-1.5 font-medium transition-colors hover:text-foreground"
            >
              Verify a subdomain
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </motion.div>
      </div>
    </section>
  );
}
