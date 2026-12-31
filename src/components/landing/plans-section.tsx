"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Check, ArrowRight, Terminal, Code2, Building2 } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { PLANS, type Plan, type PlanId } from "@/lib/plans";
import { Reveal } from "@/components/motion/reveal";
import { cn } from "@/lib/utils";

type TabKey = "plans" | "developer" | "enterprise";

const PLAN_ORDER: PlanId[] = ["BRONZE", "SILVER", "GOLD"];

const TABS: { key: TabKey; label: string }[] = [
  { key: "plans", label: "SubDNS Plans" },
  { key: "developer", label: "Developer Quotas" },
  { key: "enterprise", label: "Enterprise & Teams" },
];

export function PlansSection() {
  const [activeTab, setActiveTab] = useState<TabKey>("plans");
  const [livePlans, setLivePlans] = useState<Record<PlanId, Plan>>(PLANS);
  const prefersReduced = useReducedMotion();

  useEffect(() => {
    let active = true;
    fetch("/api/plans")
      .then((res) => (res.ok ? res.json() : Promise.reject()))
      .then((data: { plans?: Plan[] }) => {
        if (!active || !Array.isArray(data.plans) || data.plans.length === 0) {
          return;
        }
        const nextMap = { ...PLANS };
        for (const p of data.plans) {
          if (p.id in nextMap) {
            nextMap[p.id as PlanId] = p;
          }
        }
        setLivePlans(nextMap);
      })
      .catch(() => {
        // Fallback to static PLANS
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <section
      aria-labelledby="plans-section-heading"
      className="agy-ambient overflow-x-clip py-16 [--agy-gradient-opacity:0.44] sm:py-22 lg:py-28"
    >
      <div className="mx-auto max-w-[1440px] px-4 sm:px-6 lg:px-12">
        <Reveal className="mx-auto max-w-2xl text-center">
          <h2
            id="plans-section-heading"
            className="text-balance text-3xl font-medium tracking-[-0.02em] text-foreground sm:text-4xl lg:text-[2.75rem]"
          >
            Plans
          </h2>
          <p className="mt-3 text-sm text-muted-foreground sm:text-base">
            Start free on Bronze and upgrade any time for more subdomains,
            custom domains, and higher DNS record limits.
          </p>
        </Reveal>

        {/* Antigravity pill tablist */}
        <div className="mt-8 flex justify-center">
          <div
            role="tablist"
            aria-label="Plan categories"
            className="inline-flex max-w-full flex-wrap items-center justify-center gap-1 rounded-full border border-border bg-surface p-1 shadow-sm"
          >
            {TABS.map((tab) => {
              const selected = activeTab === tab.key;
              return (
                <button
                  key={tab.key}
                  role="tab"
                  type="button"
                  aria-selected={selected}
                  onClick={() => setActiveTab(tab.key)}
                  className={cn(
                    "relative rounded-full px-4 py-2 text-xs font-medium transition-colors sm:px-5 sm:text-sm",
                    selected
                      ? "bg-primary text-primary-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="mt-10">
          <AnimatePresence mode="wait">
            {activeTab === "plans" && (
              <motion.div
                key="plans"
                initial={prefersReduced ? false : { opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={prefersReduced ? { opacity: 0 } : { opacity: 0, y: -8 }}
                transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
                className="grid grid-cols-1 gap-5 md:grid-cols-3"
              >
                {PLAN_ORDER.map((id) => {
                  const plan = livePlans[id];
                  const featured = id === "SILVER";
                  return (
                    <div
                      key={plan.id}
                      className={cn(
                        "agy-frosted-card flex flex-col justify-between rounded-[24px] p-6 sm:p-8",
                        featured && "ring-2 ring-[#3186ff]/45",
                      )}
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="text-xl font-medium text-foreground">
                            {plan.name}
                          </h3>
                          {featured && (
                            <span className="rounded-full bg-[#3186ff]/12 px-2.5 py-0.5 text-[11px] font-medium text-[#3186ff]">
                              Most Popular
                            </span>
                          )}
                        </div>

                        <div className="mt-4 flex items-baseline gap-1.5">
                          <span className="text-4xl font-medium tracking-tight text-foreground">
                            {plan.priceDisplay}
                          </span>
                          <span className="text-sm text-muted-foreground">
                            {plan.price === 0 ? "forever" : "/ month"}
                          </span>
                        </div>

                        <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
                          {plan.description}
                        </p>

                        <div className="my-6 h-px bg-border/80" />

                        <ul className="space-y-2.5 text-sm">
                          {plan.features.map((feat) => (
                            <li
                              key={feat}
                              className="flex items-start gap-2.5 text-foreground/90"
                            >
                              <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#3186ff]" />
                              <span>{feat}</span>
                            </li>
                          ))}
                        </ul>
                      </div>

                      <div className="mt-8 pt-2">
                        <Link
                          href={
                            id === "BRONZE"
                              ? "/auth/register"
                              : "/pricing"
                          }
                          className={buttonVariants({
                            variant: featured ? "primary" : "secondary",
                            className: "w-full",
                          })}
                        >
                          {id === "BRONZE"
                            ? "Start with Bronze"
                            : `Choose ${plan.name}`}
                          <ArrowRight className="h-4 w-4" />
                        </Link>
                      </div>
                    </div>
                  );
                })}
              </motion.div>
            )}

            {activeTab === "developer" && (
              <motion.div
                key="developer"
                initial={prefersReduced ? false : { opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={prefersReduced ? { opacity: 0 } : { opacity: 0, y: -8 }}
                transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
                className="grid grid-cols-1 gap-5 md:grid-cols-2"
              >
                <div className="agy-frosted-card flex flex-col justify-between rounded-[24px] p-6 sm:p-8">
                  <div>
                    <div className="flex h-11 w-11 items-center justify-center rounded-full bg-[#bbe2ff]/60 text-[#3186ff]">
                      <Terminal className="h-5 w-5" />
                    </div>
                    <h3 className="mt-5 text-2xl font-medium text-foreground">
                      CLI &amp; API Quotas
                    </h3>
                    <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                      Programmatic tokens and terminal workflows scale alongside
                      your plan without extra add-on fees.
                    </p>
                    <div className="my-6 h-px bg-border/80" />
                    <ul className="space-y-2.5 text-sm text-foreground/90">
                      <li className="flex items-center gap-2.5">
                        <Check className="h-4 w-4 shrink-0 text-[#3186ff]" />
                        {livePlans.BRONZE.name}: {livePlans.BRONZE.maxApiKeys} API keys &amp;{" "}
                        {livePlans.BRONZE.activityRetentionDays}-day logs
                      </li>
                      <li className="flex items-center gap-2.5">
                        <Check className="h-4 w-4 shrink-0 text-[#3186ff]" />
                        {livePlans.SILVER.name}: {livePlans.SILVER.maxApiKeys} API keys, webhooks &amp;{" "}
                        {livePlans.SILVER.activityRetentionDays}-day logs
                      </li>
                      <li className="flex items-center gap-2.5">
                        <Check className="h-4 w-4 shrink-0 text-[#3186ff]" />
                        {livePlans.GOLD.name}: {livePlans.GOLD.maxApiKeys} API keys &amp;{" "}
                        {livePlans.GOLD.activityRetentionDays}-day audit retention
                      </li>
                    </ul>
                  </div>
                  <div className="mt-8">
                    <Link
                      href="/docs/api"
                      className={buttonVariants({
                        variant: "primary",
                        className: "w-full",
                      })}
                    >
                      Read API &amp; CLI docs
                      <ArrowRight className="h-4 w-4" />
                    </Link>
                  </div>
                </div>

                <div className="agy-frosted-card flex flex-col justify-between rounded-[24px] p-6 sm:p-8">
                  <div>
                    <div className="flex h-11 w-11 items-center justify-center rounded-full bg-[#bbe2ff]/60 text-[#3186ff]">
                      <Code2 className="h-5 w-5" />
                    </div>
                    <h3 className="mt-5 text-2xl font-medium text-foreground">
                      Webhooks, DDNS &amp; Uptime
                    </h3>
                    <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                      Built-in dynamic IP updates, signed webhook events, and
                      automated endpoint uptime monitors.
                    </p>
                    <div className="my-6 h-px bg-border/80" />
                    <ul className="space-y-2.5 text-sm text-foreground/90">
                      <li className="flex items-center gap-2.5">
                        <Check className="h-4 w-4 shrink-0 text-[#3186ff]" />
                        DDNS &amp; DynDNS-compatible update endpoint
                      </li>
                      <li className="flex items-center gap-2.5">
                        <Check className="h-4 w-4 shrink-0 text-[#3186ff]" />
                        Real-time webhook delivery logs &amp; test trigger
                      </li>
                      <li className="flex items-center gap-2.5">
                        <Check className="h-4 w-4 shrink-0 text-[#3186ff]" />
                        Official TypeScript SDK &amp; OpenAPI playground
                      </li>
                    </ul>
                  </div>
                  <div className="mt-8">
                    <Link
                      href="/developer"
                      className={buttonVariants({
                        variant: "secondary",
                        className: "w-full",
                      })}
                    >
                      Explore Developer Portal
                      <ArrowRight className="h-4 w-4" />
                    </Link>
                  </div>
                </div>
              </motion.div>
            )}

            {activeTab === "enterprise" && (
              <motion.div
                key="enterprise"
                initial={prefersReduced ? false : { opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={prefersReduced ? { opacity: 0 } : { opacity: 0, y: -8 }}
                transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
                className="agy-frosted-card mx-auto flex max-w-4xl flex-col justify-between gap-8 rounded-[24px] p-6 sm:p-10 md:flex-row md:items-center"
              >
                <div className="max-w-xl">
                  <div className="flex h-11 w-11 items-center justify-center rounded-full bg-[#bbe2ff]/60 text-[#3186ff]">
                    <Building2 className="h-5 w-5" />
                  </div>
                  <h3 className="mt-4 text-2xl font-medium text-foreground sm:text-3xl">
                    SubDNS for Organizations
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-muted-foreground sm:text-base">
                    Need shared workspaces, higher subdomain pools, dedicated
                    zones, or custom team onboarding? Let&apos;s tailor a setup
                    for your engineering org.
                  </p>
                </div>
                <div className="flex shrink-0 flex-col gap-3 sm:flex-row md:flex-col">
                  <Link
                    href="/enterprise"
                    className={buttonVariants({ variant: "primary", size: "lg" })}
                  >
                    Explore Enterprise
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                  <Link
                    href="/contact"
                    className={buttonVariants({ variant: "secondary", size: "lg" })}
                  >
                    Talk to us
                  </Link>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        <div className="mt-8 text-center">
          <Link
            href="/pricing"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
          >
            Compare full plan limits &amp; GST invoices
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
        {/* Antigravity plan-cards-footer CTAs */}
        <div className="mt-8 flex flex-wrap items-center justify-center gap-4">
          <Link
            href="/auth/register"
            className={buttonVariants({ variant: "primary", size: "lg" })}
          >
            Claim your subdomain
            <ArrowRight className="h-4 w-4" />
          </Link>
          <Link
            href="/pricing"
            className={buttonVariants({ variant: "secondary", size: "lg" })}
          >
            Compare full pricing
          </Link>
        </div>
      </div>
    </section>
  );
}
