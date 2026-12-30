"use client";

import { Globe, Shield, Terminal, ArrowRight } from "lucide-react";
import Link from "next/link";

const features = [
  {
    icon: Globe,
    title: "Your Corner, Instantly",
    description:
      "Pick any available subdomain under m2hio.in and go live in seconds. No forms, no approvals. Just you and your next project.",
    cta: "Claim yours",
    href: "/auth/register",
    preview: "my-project.m2hio.in",
  },
  {
    icon: Shield,
    title: "Automatic SSL, Zero Effort",
    description:
      "Wildcard SSL certificates and Cloudflare proxying. Enterprise-grade security that just works — no configuration needed.",
    cta: "View docs",
    href: "/docs",
    preview: "TLS 1.3 · Cloudflare Edge",
  },
  {
    icon: Terminal,
    title: "Ship From the Terminal",
    description:
      "Create subdomains, manage DNS, and automate your entire workflow with our CLI and REST API. Programmatic control over everything.",
    cta: "API reference",
    href: "/docs/api",
    preview: "$ npx subdns claim app",
  },
];

export function Features() {
  return (
    <section className="section-pad border-t border-border bg-background">
      <div className="container-marketing">
        <div className="mx-auto max-w-2xl text-center">
          <h2 className="display-lg text-foreground">Everything you need to build</h2>
          <p className="mt-4 text-base text-muted-foreground sm:text-lg">
            From personal projects to production apps — claim your place on the web with tools that just work.
          </p>
        </div>

        <div className="mt-12 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {features.map((feature) => {
            const Icon = feature.icon;
            return (
              <div
                key={feature.title}
                className="flex flex-col rounded-3xl border border-border bg-surface p-6 transition-colors duration-200 hover:border-border-strong sm:p-7"
              >
                <div className="mb-6 flex items-center justify-between rounded-2xl border border-border bg-card px-4 py-3.5">
                  <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-surface text-foreground">
                    <Icon className="h-4 w-4" />
                  </div>
                  <span className="truncate font-mono text-xs text-muted-foreground">
                    {feature.preview}
                  </span>
                </div>

                <h3 className="text-xl font-medium tracking-tight text-foreground">{feature.title}</h3>
                <p className="mt-2.5 flex-1 text-sm leading-relaxed text-muted-foreground">
                  {feature.description}
                </p>
                <Link
                  href={feature.href}
                  className="mt-6 inline-flex items-center gap-1.5 text-sm font-medium text-foreground transition-opacity hover:opacity-75"
                >
                  {feature.cta}
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
