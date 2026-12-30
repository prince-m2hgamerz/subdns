import type { Metadata } from "next";
import Link from "next/link";
import { Navbar } from "@/components/landing/navbar";
import { Features } from "@/components/landing/features";
import { Footer } from "@/components/landing/footer";
import { Button } from "@/components/ui/button";
import { Reveal } from "@/components/motion/reveal";
import { safeJsonLd } from "@/lib/utils";

export const metadata: Metadata = {
  title: "Everything SubDNS — SubDNS",
  description:
    "Free subdomains on m2hio.in with full DNS control, Cloudflare global edge, CLI & API access, and developer-first tools.",
  alternates: { canonical: "https://subdns.m2hio.in/features" },
};

const details = [
  {
    title: "Subdomain Management",
    items: [
      "Claim your free corner — any available subdomain under m2hio.in",
      "Auto-configure CNAME targets in seconds",
      "Check availability in real time",
      "Provisioned instantly across Cloudflare's global edge",
      "Release, transfer, and reclaim with zero friction",
      "Bulk operations for power users and automation",
    ],
  },
  {
    title: "DNS Control",
    items: [
      "Full record types — A, AAAA, CNAME, TXT, MX, SRV, CAA",
      "Orange-cloud toggle for Cloudflare proxy and DDoS protection",
      "Custom TTL per record for precision control",
      "Search and filter across all your DNS records",
      "Batch add, edit, and delete operations",
      "Real-time propagation — changes take effect in seconds",
    ],
  },
  {
    title: "Security",
    items: [
      "Free auto-renewing SSL/TLS for every subdomain",
      "Enterprise DDoS protection backed by Cloudflare",
      "API key authentication for programmatic access",
      "Granular role-based access control",
      "Full audit trail — every change, who made it, when",
      "Rate limiting on all endpoints to keep the platform stable",
    ],
  },
  {
    title: "Developer Tools",
    items: [
      "REST API — script everything, automate anything",
      "CLI — manage DNS from your terminal, no UI required",
      "Webhooks — get notified the instant DNS changes",
      "Activity logs — full visibility into every action",
      "Multi-environment workflows for dev, staging, and prod",
      "CI/CD native — integrate DNS into your deployment pipeline",
    ],
  },
];

export default function FeaturesPage() {
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "WebPage",
    name: "Everything SubDNS — Features",
    description:
      "Free subdomains on m2hio.in with full DNS control, Cloudflare global edge, CLI & API access, and developer-first tools.",
    url: "https://subdns.m2hio.in/features",
    about: {
      "@type": "Thing",
      name: "SubDNS Features",
      description: "Free subdomain service with DNS management, Cloudflare proxy, CLI, API, and security tools.",
    },
  };

  return (
    <div className="min-h-screen bg-background text-foreground">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(jsonLd) }} />
      <Navbar />
      <main className="pt-14">
        <section className="section-pad">
          <div className="container-marketing">
            <Reveal className="mx-auto max-w-3xl text-center">
              <h1 className="display-xl text-foreground">Everything SubDNS</h1>
              <p className="mt-5 text-base leading-relaxed text-muted-foreground sm:text-lg">
                Your free corner of the internet comes with enterprise-grade DNS — CLI, API, global edge proxy, and full record control. No credit card, no catch.
              </p>
              <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
                <Link href="/auth/register">
                  <Button variant="primary" size="lg">Claim your subdomain</Button>
                </Link>
                <Link href="/docs">
                  <Button variant="secondary" size="lg">Read the docs</Button>
                </Link>
              </div>
            </Reveal>
          </div>
        </section>

        <section className="section-pad border-t border-border">
          <div className="container-marketing">
            <div className="mx-auto max-w-4xl">
              <h2 className="display-md text-center text-foreground">Three ways to use SubDNS</h2>
              <div className="mt-10 grid gap-6 sm:grid-cols-3">
                <div className="agy-frosted-card rounded-3xl p-6">
                  <div className="text-xs font-medium uppercase tracking-wider text-subtle-foreground">Web UI</div>
                  <h3 className="mt-2 text-lg font-medium text-foreground">Dashboard-first</h3>
                  <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                    Claim subdomains, manage DNS records, and monitor activity — all from your browser. No installation needed.
                  </p>
                </div>
                <div className="agy-frosted-card rounded-3xl p-6">
                  <div className="text-xs font-medium uppercase tracking-wider text-subtle-foreground">CLI</div>
                  <h3 className="mt-2 text-lg font-medium text-foreground">Terminal-native</h3>
                  <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                    Manage everything from your command line. Ideal for developers who live in the terminal and want to script DNS operations.
                  </p>
                </div>
                <div className="agy-frosted-card rounded-3xl p-6">
                  <div className="text-xs font-medium uppercase tracking-wider text-subtle-foreground">API</div>
                  <h3 className="mt-2 text-lg font-medium text-foreground">Automation-ready</h3>
                  <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                    Integrate DNS into your CI/CD pipeline, deployment scripts, or infrastructure-as-code workflows with our REST API and SDKs.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        <Features />

        <section className="section-pad border-t border-border">
          <div className="container-marketing">
            <div className="grid gap-6 md:grid-cols-2">
              {details.map((group) => (
                <div key={group.title} className="rounded-3xl border border-border bg-surface p-7">
                  <h3 className="text-xl font-medium tracking-tight text-foreground">{group.title}</h3>
                  <ul className="mt-4 space-y-2.5">
                    {group.items.map((item) => (
                      <li key={item} className="flex items-start gap-2.5 text-sm leading-relaxed text-muted-foreground">
                        <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-foreground/40" />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </div>
        </section>
      </main>
      <Footer />
    </div>
  );
}
