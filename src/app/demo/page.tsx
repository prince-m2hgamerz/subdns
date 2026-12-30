import type { Metadata } from "next";
import Link from "next/link";
import { Navbar } from "@/components/landing/navbar";
import { Footer } from "@/components/landing/footer";
import { Button } from "@/components/ui/button";
import { Play, Terminal, Globe, Code, Zap, ArrowRight } from "lucide-react";

export const metadata: Metadata = {
  title: "How SubDNS Works — SubDNS",
  description:
    "From claiming your free subdomain to managing DNS records at the edge — a step-by-step walkthrough of everything you can build with SubDNS.",
};

const steps = [
  {
    icon: Globe,
    title: "1. Claim Your Subdomain",
    description: "Pick any available name on m2hio.in. Your corner of the internet with instant DNS control.",
  },
  {
    icon: Code,
    title: "2. Configure DNS Records",
    description: "Add A, CNAME, TXT, MX, or AAAA records through our web UI, CLI, or REST API.",
  },
  {
    icon: Zap,
    title: "3. Deploy & Scale",
    description: "Enable Cloudflare proxy for DDoS protection, automatic SSL, and global edge delivery.",
  },
  {
    icon: Terminal,
    title: "4. Manage Programmatically",
    description: "Use our CLI for terminal workflows or our API for CI/CD pipelines and automation.",
  },
];

const walkthroughs = [
  {
    title: "Deploy a Portfolio Site",
    description:
      "Claim a subdomain like yourname.m2hio.in, point a CNAME to your Vercel/Netlify deployment, and enable Cloudflare proxy. In under two minutes, your site is live with automatic HTTPS, DDoS protection, and global CDN caching. No configuration files, no SSL setup, no DevOps overhead.",
  },
  {
    title: "Set Up Dynamic DNS",
    description:
      "Running a home server or self-hosted service? Use the SubDNS CLI or API to update an A record pointing to your home IP. Pair it with a cron job or a CI workflow that calls our API whenever your IP changes. Your service stays reachable at mybox.m2hio.in without a static IP or a DDNS provider.",
  },
  {
    title: "Preview Deployments on Every Push",
    description:
      "Wire SubDNS into your CI/CD pipeline. Each pull request gets a unique subdomain like pr-42.m2hio.in pointing to your preview deployment. The API creates and destroys DNS records automatically — your team reviews features in a live environment without touching production DNS.",
  },
  {
    title: "Route Email Through SubDomains",
    description:
      "Use MX and TXT records to route email through your subdomain. Configure SPF, DKIM, and DMARC policies on your m2hio.in subdomain to send authenticated email from your side projects, newsletters, or transactional services — all managed from a single dashboard.",
  },
];

export default function DemoPage() {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <Navbar />
      <main className="pt-14">
        <section className="section-pad">
          <div className="container-marketing">
            <div className="mx-auto max-w-3xl text-center">
              <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-border bg-surface px-4 py-1.5 text-sm font-medium text-muted-foreground">
                <Play className="h-3.5 w-3.5" />
                See SubDNS in action
              </div>
              <h1 className="display-xl text-foreground">See how SubDNS works</h1>
              <p className="mt-5 text-base leading-relaxed text-muted-foreground sm:text-lg">
                From claiming your subdomain to managing DNS records on the global edge — get a live walkthrough of everything SubDNS can do.
              </p>
              <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
                <Link href="/auth/register">
                  <Button variant="primary" size="lg">Try it free</Button>
                </Link>
                <Link href="/contact">
                  <Button variant="secondary" size="lg">Book a walkthrough</Button>
                </Link>
              </div>
            </div>
          </div>
        </section>

        <section className="section-pad border-t border-border">
          <div className="container-marketing">
            <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-4">
              {steps.map((step) => (
                <div key={step.title} className="rounded-3xl border border-border bg-surface p-6">
                  <div className="mb-4 flex h-10 w-10 items-center justify-center rounded-xl border border-border bg-card text-foreground">
                    <step.icon className="h-5 w-5" />
                  </div>
                  <h2 className="text-base font-medium text-foreground">{step.title}</h2>
                  <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{step.description}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="section-pad border-t border-border">
          <div className="container-marketing">
            <div className="mx-auto max-w-3xl">
              <h2 className="display-md text-center text-foreground">Real-world walkthroughs</h2>
              <div className="mt-10 space-y-5">
                {walkthroughs.map((w) => (
                  <div key={w.title} className="rounded-3xl border border-border bg-surface p-6 sm:p-7">
                    <h3 className="text-lg font-medium text-foreground">{w.title}</h3>
                    <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{w.description}</p>
                  </div>
                ))}
              </div>
              <div className="mt-8 text-center">
                <Link
                  href="/docs"
                  className="inline-flex items-center gap-2 text-sm font-medium text-foreground hover:opacity-75"
                >
                  Read the full documentation <ArrowRight className="h-4 w-4" />
                </Link>
              </div>
            </div>
          </div>
        </section>

        <section className="section-pad border-t border-border">
          <div className="container-marketing">
            <div className="mx-auto max-w-2xl text-center">
              <h2 className="display-md text-foreground">Ready to try it?</h2>
              <p className="mt-4 text-base text-muted-foreground">
                No credit card required. Claim your free subdomain in seconds and start building.
              </p>
              <div className="mt-8">
                <Link href="/auth/register">
                  <Button variant="primary" size="lg">Claim your free subdomain</Button>
                </Link>
              </div>
            </div>
          </div>
        </section>
      </main>
      <Footer />
    </div>
  );
}
