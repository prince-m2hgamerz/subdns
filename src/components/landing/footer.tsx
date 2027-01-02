"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { Globe, Network, Users, Eye } from "lucide-react";
import { Logo } from "@/components/logo";

gsap.registerPlugin(ScrollTrigger);

interface PublicStats {
  subdomains: number;
  dnsRecords: number;
  users: number;
  websiteVisits: number;
  updatedAt?: string;
}

const FOOTER_COLUMNS = [
  {
    title: "Product",
    links: [
      { label: "Features", href: "/features" },
      { label: "Pricing", href: "/pricing" },
      { label: "Interactive Demo", href: "/demo" },
      { label: "Verify Subdomain", href: "/verify" },
      { label: "Status", href: "/status" },
    ],
  },
  {
    title: "Developers",
    links: [
      { label: "Documentation", href: "/docs" },
      { label: "REST API", href: "/docs/api" },
      { label: "SubDNS CLI", href: "/docs/cli" },
      { label: "TypeScript SDK", href: "/docs/sdk" },
      { label: "Developer Portal", href: "/developer" },
    ],
  },
  {
    title: "Resources",
    links: [
      { label: "Blog", href: "/blog" },
      { label: "Changelog", href: "/changelog" },
      { label: "FAQ", href: "/faq" },
      { label: "Tutorials", href: "/docs/tutorials/getting-started" },
    ],
  },
  {
    title: "Company",
    links: [
      { label: "About", href: "/about" },
      { label: "Enterprise", href: "/enterprise" },
      { label: "Security", href: "/security" },
      { label: "Report Abuse", href: "/report-abuse" },
      { label: "Contact", href: "/contact" },
    ],
  },
];

const WORDMARK_LETTERS = ["S", "u", "b", "D", "N", "S"];

let lastVisitRecordedAt = 0;

export function Footer() {
  const wordmarkRef = useRef<HTMLDivElement>(null);
  const [stats, setStats] = useState<PublicStats | null>(null);

  useEffect(() => {
    let active = true;
    const now = Date.now();
    const shouldIncrementVisit = now - lastVisitRecordedAt > 3000;
    if (shouldIncrementVisit) {
      lastVisitRecordedAt = now;
    }

    async function loadStats(method: "GET" | "POST") {
      try {
        const res = await fetch("/api/stats/public", {
          method,
          cache: "no-store",
        });
        if (!res.ok) return;
        const json = (await res.json()) as PublicStats;
        if (active && typeof json.subdomains === "number") {
          setStats(json);
        }
      } catch {
        // Keep last observed stats silently if offline
      }
    }

    void loadStats(shouldIncrementVisit ? "POST" : "GET");
    const interval = setInterval(() => {
      void loadStats("GET");
    }, 15000);

    return () => {
      active = false;
      clearInterval(interval);
    };
  }, []);

  useEffect(() => {
    const prefersReduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    if (prefersReduced) return;

    const container = wordmarkRef.current;
    if (!container) return;

    const ctx = gsap.context(() => {
      const letters = gsap.utils.toArray<HTMLElement>(".agy-footer-letter");
      gsap.fromTo(
        letters,
        { y: 28, opacity: 0.35 },
        {
          y: 0,
          opacity: 1,
          stagger: 0.045,
          duration: 0.7,
          ease: "power3.out",
          scrollTrigger: {
            trigger: container,
            start: "top 92%",
            toggleActions: "play none none reverse",
          },
        },
      );
    }, wordmarkRef);

    return () => ctx.revert();
  }, []);

  const statItems = [
    {
      label: "Subdomains Created",
      value: stats ? stats.subdomains.toLocaleString() : "—",
      icon: Globe,
    },
    {
      label: "DNS Records Managed",
      value: stats ? stats.dnsRecords.toLocaleString() : "—",
      icon: Network,
    },
    {
      label: "Active Users",
      value: stats ? stats.users.toLocaleString() : "—",
      icon: Users,
    },
    {
      label: "Website Visited",
      value: stats ? stats.websiteVisits.toLocaleString() : "—",
      icon: Eye,
    },
  ];

  return (
    <footer className="border-t border-border bg-background/88 pt-12 backdrop-blur-sm sm:pt-16">
      <div className="mx-auto max-w-[1440px] px-4 sm:px-6 lg:px-12">
        {/* Live Realtime Platform Stats Strip */}
        <div
          aria-label="Live SubDNS platform statistics"
          className="agy-frosted-card rounded-[24px] p-5 sm:p-6"
        >
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex items-center gap-2 text-xs font-medium text-foreground">
              <span className="inline-flex h-2 w-2 rounded-full bg-success shadow-[0_0_0_3px_rgba(22,163,74,0.2)]" />
              <span>Realtime Platform Telemetry</span>
            </div>
            <span className="text-[11px] text-muted-foreground">
              Synced live with database
            </span>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-4">
            {statItems.map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.label}
                  className="flex flex-col gap-2.5 rounded-2xl border border-border/70 bg-background/70 p-3.5 sm:flex-row sm:items-start sm:gap-3 sm:p-4"
                >
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#bbe2ff]/60 text-[#3186ff] sm:h-9 sm:w-9">
                    <Icon className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <div className="text-xl font-medium tracking-tight text-foreground tabular-nums sm:text-2xl">
                      {item.value}
                    </div>
                    <div className="mt-0.5 text-[11px] leading-snug text-muted-foreground sm:text-xs">
                      {item.label}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Giant Antigravity-inspired wordmark */}
        <div
          ref={wordmarkRef}
          aria-hidden="true"
          className="my-10 select-none overflow-hidden py-1 text-center sm:my-12"
        >
          <div className="inline-flex items-baseline justify-center font-medium leading-[0.86] tracking-[-0.055em] text-black text-[clamp(4.25rem,18vw,15rem)]">
            {WORDMARK_LETTERS.map((ch, idx) => (
              <span key={`${ch}-${idx}`} className="agy-footer-letter inline-block">
                {ch}
              </span>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-10 lg:grid-cols-12">
          {/* Brand summary */}
          <div className="lg:col-span-4">
            <Logo />
            <p className="mt-4 max-w-xs text-sm leading-relaxed text-muted-foreground">
              Fast, reliable subdomains on{" "}
              <code className="rounded bg-secondary px-1 py-0.5 font-mono text-xs text-foreground">
                m2hio.in
              </code>{" "}
              with Cloudflare edge DNS, instant SSL, CLI, and REST API.
            </p>
          </div>

          {/* Link columns */}
          <div className="grid grid-cols-2 gap-8 sm:grid-cols-4 lg:col-span-8">
            {FOOTER_COLUMNS.map((col) => (
              <div key={col.title}>
                <h3 className="text-xs font-semibold uppercase tracking-wider text-foreground">
                  {col.title}
                </h3>
                <ul className="mt-4 space-y-2.5">
                  {col.links.map((link) => (
                    <li key={link.href}>
                      <Link
                        href={link.href}
                        className="text-sm text-muted-foreground transition-colors hover:text-foreground"
                      >
                        {link.label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>

        {/* Legal & status row */}
        <div className="mt-12 flex flex-col gap-4 border-t border-border/80 pt-6 pb-8 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
          <p>© {new Date().getFullYear()} SubDNS by M2HIO. All rights reserved.</p>
          <div className="flex flex-wrap items-center gap-5">
            <Link href="/privacy" className="hover:text-foreground">
              Privacy Policy
            </Link>
            <Link href="/terms" className="hover:text-foreground">
              Terms of Service
            </Link>
            <Link href="/legal/aup" className="hover:text-foreground">
              Acceptable Use
            </Link>
            <Link href="/status" className="hover:text-foreground">
              System Status
            </Link>
          </div>
        </div>
      </div>
    </footer>
  );
}
