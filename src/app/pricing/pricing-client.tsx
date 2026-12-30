"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Navbar } from "@/components/landing/navbar";
import { Footer } from "@/components/landing/footer";
import { Button } from "@/components/ui/button";
import { Check } from "lucide-react";
import { PLANS, type Plan } from "@/lib/plans";
import { cn } from "@/lib/utils";
import { Reveal } from "@/components/motion/reveal";

type DisplayPlan = Plan & {
  name: string;
  description: string;
  price: number;
  priceDisplay: string;
  features: string[];
};

const planMeta: Record<string, { eyebrow: string; cta: string; featured: boolean; tag?: string; href: string }> = {
  BRONZE: { eyebrow: "Free forever", cta: "Claim your subdomain", featured: false, href: "/auth/register" },
  SILVER: { eyebrow: "Most popular", cta: "Go Silver", featured: true, tag: "Recommended", href: "/auth/register" },
  GOLD: { eyebrow: "Teams & scale", cta: "Go Gold", featured: false, href: "/auth/register" },
};

const pricingFaqs = [
  {
    q: "Can I upgrade from Bronze to Silver without losing my subdomains?",
    a: "Yes. Upgrading preserves all existing subdomains and DNS records. You gain access to additional features immediately, and your billing is prorated for the remainder of the month.",
  },
  {
    q: "What happens if I downgrade or cancel?",
    a: "You keep access until the end of your billing cycle. After that, your account reverts to Bronze limits. If you exceed Bronze limits, we will notify you before any action is taken, giving you time to upgrade or clean up unused subdomains.",
  },
  {
    q: "Is there a free trial for Silver or Gold?",
    a: "Bronze is always free and includes 10 subdomains with full DNS record support. Silver and Gold do not offer a free trial, but you can start on Bronze and upgrade at any time — all your configuration carries over.",
  },
  {
    q: "Which plan supports Cloudflare proxying (orange cloud)?",
    a: "Cloudflare proxy — which provides DDoS protection, SSL, and CDN caching — is included across Bronze, Silver, and Gold. Silver and Gold expand your subdomain limits, record quotas, and activity log retention.",
  },
  {
    q: "Can I pay annually for a discount?",
    a: "Not yet, but annual billing is on our roadmap. Follow our changelog or contact us to be notified when it ships.",
  },
];

export function PricingPage() {
  const [plans, setPlans] = useState<DisplayPlan[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch("/api/plans")
      .then((r) => r.json())
      .then((data) => setPlans(data.plans ?? []))
      .catch(() => setPlans(Object.values(PLANS) as DisplayPlan[]))
      .finally(() => setLoading(false));
  }, []);

  const display = loading || plans.length === 0 ? (Object.values(PLANS) as DisplayPlan[]) : plans;
  const bronzePlan = display.find((p) => p.id === "BRONZE");
  const matchedSubdomainCount = bronzePlan?.features
    ?.map((f) => f.match(/(\d+)\s+subdomains?/i)?.[1])
    .find(Boolean);
  const bronzeSubdomains =
    matchedSubdomainCount ??
    String(bronzePlan?.maxSubdomains ?? PLANS.BRONZE.maxSubdomains);

  const faqs = pricingFaqs.map((item) =>
    item.q.includes("free trial")
      ? {
          ...item,
          a: `Bronze is always free and includes ${bronzeSubdomains} subdomains with full DNS record support. Silver and Gold do not offer a free trial, but you can start on Bronze and upgrade at any time — all your configuration carries over.`,
        }
      : item,
  );

  return (
    <div className="min-h-screen bg-background text-foreground">
      <Navbar />
      <main className="pt-14">
        <section className="section-pad">
          <div className="container-marketing">
            <Reveal className="mx-auto max-w-2xl text-center">
              <h1 className="display-xl text-foreground">Simple pricing</h1>
              <p className="mt-5 text-base leading-relaxed text-muted-foreground sm:text-lg">
                Every developer deserves a free corner of the internet. Start there. Upgrade when you need more. No surprises, no fine print.
              </p>
            </Reveal>

            <div className="mt-14 grid gap-6 md:grid-cols-3">
              {display.map((plan) => {
                const meta = planMeta[plan.id] ?? { eyebrow: "Plan", cta: "Get started", featured: false, href: "/auth/register" };

                return (
                  <div
                    key={plan.id}
                    className={cn(
                      "agy-frosted-card flex flex-col justify-between rounded-3xl p-7 transition-transform duration-200 hover:-translate-y-0.5 sm:p-8",
                      meta.featured
                        ? "ring-2 ring-[#3186ff]/45"
                        : "",
                    )}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium text-muted-foreground">{meta.eyebrow}</span>
                        {meta.tag && (
                          <span className="rounded-full bg-primary px-2.5 py-0.5 text-[11px] font-medium text-primary-foreground">
                            {meta.tag}
                          </span>
                        )}
                      </div>

                      <h2 className="mt-3 text-2xl font-medium tracking-tight text-foreground">
                        {plan.name}
                      </h2>

                      <div className="mt-2 flex items-baseline gap-1.5">
                        <span className="text-3xl font-medium tracking-tight text-foreground">
                          {plan.priceDisplay}
                        </span>
                        <span className="text-sm text-muted-foreground">/month</span>
                      </div>

                      <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
                        {plan.description}
                      </p>

                      <ul className="mt-6 space-y-2.5 border-t border-border pt-6">
                        {plan.features.map((f) => (
                          <li key={f} className="flex items-start gap-2.5 text-sm text-muted-foreground">
                            <Check className="mt-0.5 h-4 w-4 shrink-0 text-foreground" />
                            <span>{f}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <Link href={meta.href} className="mt-8 block">
                      <Button
                        variant={meta.featured ? "primary" : "outline"}
                        size="lg"
                        className="w-full"
                      >
                        {meta.cta}
                      </Button>
                    </Link>
                  </div>
                );
              })}
            </div>

            <p className="mt-10 text-center text-sm text-muted-foreground">
              Need custom limits or white-label infrastructure?{" "}
              <Link href="/enterprise" className="font-medium text-foreground underline underline-offset-4 hover:opacity-80">
                Talk to us about Enterprise
              </Link>
              .
            </p>
          </div>
        </section>

        <section className="section-pad border-t border-border">
          <div className="container-marketing">
            <div className="mx-auto max-w-3xl">
              <h2 className="display-md text-center text-foreground">Plan comparison FAQ</h2>
              <div className="mt-10 space-y-4">
                {faqs.map((item) => (
                  <div key={item.q} className="rounded-2xl border border-border bg-surface p-6">
                    <h3 className="text-base font-medium text-foreground">{item.q}</h3>
                    <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{item.a}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>
      </main>
      <Footer />
    </div>
  );
}
