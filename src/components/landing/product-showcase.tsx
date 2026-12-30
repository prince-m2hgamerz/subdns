"use client";

import Link from "next/link";
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Code2,
  Globe,
  Package,
  Play,
  Terminal,
} from "lucide-react";
import { Reveal, StaggerGroup, StaggerItem } from "@/components/motion/reveal";

const TOOL_ROWS = [
  {
    title: "DNS & DDNS",
    linkLabel: "Explore DNS",
    description:
      "Configure A, AAAA, CNAME, MX, TXT, SRV, dynamic IPs, and proxied edge routing.",
    href: "/features",
    icon: Globe,
  },
  {
    title: "CLI",
    linkLabel: "Explore CLI",
    description:
      "Claim subdomains and push live DNS updates directly from your terminal.",
    href: "/docs/cli",
    icon: Terminal,
  },
  {
    title: "REST API",
    linkLabel: "Explore API",
    description:
      "Automate zones, webhooks, API keys, and SSL checks over clean JSON endpoints.",
    href: "/docs/api",
    icon: Code2,
  },
  {
    title: "SDK",
    linkLabel: "Explore SDK",
    description:
      "Typed TypeScript client built for Node.js, Next.js, Edge runtimes, and scripts.",
    href: "/docs/sdk",
    icon: Package,
  },
];

const SAMPLE_RECORDS = [
  { type: "A", name: "@", content: "192.0.2.42", proxied: true },
  { type: "CNAME", name: "www", content: "edge.m2hio.in", proxied: true },
  { type: "TXT", name: "_verify", content: "subdns-site=verified", proxied: false },
  { type: "MX", name: "@", content: "10 mail.m2hio.in", proxied: false },
];

export function ProductShowcase() {
  return (
    <section
      aria-labelledby="product-showcase-heading"
      className="agy-velocity overflow-x-clip py-16 [--agy-gradient-opacity:0.46] sm:py-22 lg:py-28"
    >
      <div className="mx-auto max-w-[1440px] px-4 sm:px-6 lg:px-12">
        {/* Centered Antigravity-style section header */}
        <Reveal className="mx-auto mb-8 max-w-[820px] text-center sm:mb-12">
          <h2
            id="product-showcase-heading"
            className="text-balance text-3xl font-medium tracking-[-0.02em] text-foreground sm:text-4xl lg:text-[2.75rem]"
          >
            SubDNS, everywhere you build
          </h2>
        </Reveal>

        {/* Antigravity asymmetric 1.42fr / 1fr frosted layout */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.42fr)_minmax(0,1fr)]">
          {/* Left Hero Featured Card: media frame top, body bottom */}
          <Reveal className="agy-frosted-card flex flex-col overflow-hidden rounded-[24px]">
            <div className="flex flex-1 flex-col justify-center border-b border-[#0f173a]/10 bg-[#f2f5fa] p-5 sm:p-7">
              <div className="overflow-hidden rounded-2xl border border-[#0f173a]/10 bg-white shadow-[0_12px_32px_-16px_rgba(15,23,58,0.16)]">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 bg-surface/60 px-4 py-3 text-xs">
                  <div className="flex items-center gap-2">
                    <span className="h-2.5 w-2.5 rounded-full bg-success" />
                    <span className="font-mono font-medium text-foreground">
                      app.m2hio.in
                    </span>
                  </div>
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-success-muted px-2.5 py-0.5 text-[11px] font-medium text-success">
                    <CheckCircle2 className="h-3 w-3" />
                    SSL Active &amp; Proxied
                  </span>
                </div>
                <div className="divide-y divide-border/60">
                  {SAMPLE_RECORDS.map((rec) => (
                    <div
                      key={`${rec.type}-${rec.name}`}
                      className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-xs"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span className="inline-flex w-14 shrink-0 justify-center rounded-md bg-secondary px-2 py-0.5 font-mono text-[11px] font-medium text-foreground">
                          {rec.type}
                        </span>
                        <span className="font-mono font-medium text-foreground">
                          {rec.name}
                        </span>
                        <span className="truncate font-mono text-muted-foreground">
                          {rec.content}
                        </span>
                      </div>
                      <span
                        className={
                          rec.proxied
                            ? "rounded-full bg-[#3186ff]/12 px-2.5 py-0.5 text-[11px] font-medium text-[#3186ff]"
                            : "rounded-full bg-secondary px-2.5 py-0.5 text-[11px] font-medium text-muted-foreground"
                        }
                      >
                        {rec.proxied ? "Proxied" : "DNS Only"}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex flex-col items-start p-7 sm:p-8">
              <h3 className="text-2xl font-medium tracking-[-0.01em] text-foreground">
                Dashboard
              </h3>
              <p className="mt-2 max-w-xl text-[15px] leading-relaxed text-muted-foreground">
                Command center for subdomains, edge routing, uptime monitors, and
                real-time DNS propagation.
              </p>
              <Link
                href="/dashboard"
                className="group mt-4 inline-flex items-center gap-1.5 text-sm font-medium text-foreground transition-colors hover:text-[#3186ff]"
              >
                Explore Dashboard
                <ArrowRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-1" />
              </Link>
            </div>
          </Reveal>

          {/* Right Stacked List Card */}
          <Reveal
            delay={0.08}
            className="agy-frosted-card flex flex-col justify-between rounded-[24px] px-6 py-2 sm:px-7"
          >
            <StaggerGroup className="flex h-full flex-col justify-between divide-y divide-[#0f173a]/12">
              {TOOL_ROWS.map((row) => {
                const Icon = row.icon;
                return (
                  <StaggerItem key={row.title} className="py-5 sm:py-6">
                    <div className="flex items-start gap-4">
                      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[10px] border border-[#bbe2ff]/85 bg-[#bbe2ff]/38 text-foreground">
                        <Icon className="h-5 w-5" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                          <h3 className="text-xl font-medium tracking-[-0.01em] text-foreground">
                            {row.title}
                          </h3>
                          <Link
                            href={row.href}
                            className="group inline-flex items-center gap-1 text-sm font-medium whitespace-nowrap text-foreground transition-colors hover:text-[#3186ff]"
                          >
                            <span>{row.linkLabel}</span>
                            <ArrowRight className="h-3.5 w-3.5 transition-transform duration-200 group-hover:translate-x-0.5" />
                          </Link>
                        </div>
                        <p className="mt-1.5 text-[14.5px] leading-relaxed text-muted-foreground">
                          {row.description}
                        </p>
                      </div>
                    </div>
                  </StaggerItem>
                );
              })}
            </StaggerGroup>
          </Reveal>
        </div>

        {/* Antigravity bottom 2-column asymmetric secondary strip */}
        <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.42fr)_minmax(0,1fr)]">
          <Reveal delay={0.05}>
            <Link
              href="/docs"
              className="agy-secondary-tile group flex min-h-[96px] items-center justify-between gap-5 rounded-[24px] px-7 py-7 sm:px-8"
            >
              <div className="flex items-center gap-4">
                <span className="grid h-11 w-11 shrink-0 place-items-center rounded-[12px] border border-[#bbe2ff]/85 bg-[#bbe2ff]/38 text-foreground">
                  <BookOpen className="h-5 w-5" />
                </span>
                <div>
                  <h3 className="text-[clamp(1.2rem,1.8vw,1.625rem)] font-medium tracking-[-0.01em] text-foreground group-hover:underline group-hover:underline-offset-4">
                    Documentation &amp; Guides
                  </h3>
                  <p className="mt-0.5 text-sm text-muted-foreground">
                    DNS tutorials, CLI command reference, and REST API guides.
                  </p>
                </div>
              </div>
              <ArrowRight className="h-5 w-5 shrink-0 text-foreground transition-transform duration-200 group-hover:translate-x-1" />
            </Link>
          </Reveal>

          <Reveal delay={0.1}>
            <Link
              href="/demo"
              className="agy-secondary-tile group flex min-h-[96px] items-center justify-between gap-5 rounded-[24px] px-7 py-7 sm:px-8"
            >
              <div className="flex items-center gap-4">
                <span className="grid h-11 w-11 shrink-0 place-items-center rounded-[12px] border border-[#bbe2ff]/85 bg-[#bbe2ff]/38 text-foreground">
                  <Play className="h-5 w-5" />
                </span>
                <div>
                  <h3 className="text-[clamp(1.2rem,1.8vw,1.625rem)] font-medium tracking-[-0.01em] text-foreground group-hover:underline group-hover:underline-offset-4">
                    Interactive Sandbox
                  </h3>
                  <p className="mt-0.5 text-sm text-muted-foreground">
                    Test claiming a subdomain and configuring DNS live.
                  </p>
                </div>
              </div>
              <ArrowRight className="h-5 w-5 shrink-0 text-foreground transition-transform duration-200 group-hover:translate-x-1" />
            </Link>
          </Reveal>
        </div>
      </div>
    </section>
  );
}
