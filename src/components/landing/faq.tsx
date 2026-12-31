"use client";

import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { PLANS } from "@/lib/plans";
import { cn } from "@/lib/utils";

const faqs = [
  {
    question: "What can I build with my subdomain?",
    answer:
      "Anything you can imagine. A portfolio, an API, a blog, project docs, a landing page, a staging environment, or something we haven't thought of yet. If it lives on the web, it belongs here. Just keep it legal and respectful.",
  },
  {
    question: "Is it really, truly free?",
    answer:
      "No tricks, no trials, no hidden costs. You get a subdomain, full DNS control, Cloudflare proxying, and automatic SSL — all free, forever. We believe the infrastructure for building on the web should be a public good, not a line item.",
  },
  {
    question: "How fast do DNS changes propagate?",
    answer:
      "With Cloudflare's global network, changes propagate in seconds — not hours. Most updates are live before you can refresh the page.",
  },
  {
    question: "Can I bring my own custom domain?",
    answer:
      "SubDNS is designed for m2hio.in subdomains, and you can also verify custom domains or point your subdomain anywhere using our full set of DNS records.",
  },
  {
    question: "What DNS record types do you support?",
    answer:
      "A, AAAA, CNAME, TXT, MX, SRV, and CAA — everything you need to route traffic, verify ownership, and configure email. All managed through Cloudflare's edge.",
  },
  {
    question: "Are there any usage limits?",
    answer:
      `Free Bronze accounts include up to ${PLANS.BRONZE.maxSubdomains} subdomains and ${PLANS.BRONZE.maxDnsRecords} DNS records. Silver and Gold plans expand those limits for larger projects.`,
  },
];

export function FAQ() {
  const [openIndex, setOpenIndex] = useState<number | null>(null);

  return (
    <section id="faq" className="section-pad border-t border-border bg-background">
      <div className="container-marketing">
        <div className="mx-auto max-w-2xl text-center">
          <h2 className="display-lg text-foreground">Questions? We&apos;ve got answers.</h2>
        </div>

        <div className="mx-auto mt-12 max-w-2xl space-y-3">
          {faqs.map((faq, i) => (
            <div
              key={faq.question}
              className="overflow-hidden rounded-2xl border border-border bg-surface transition-colors duration-200 hover:border-border-strong"
            >
              <button
                type="button"
                aria-expanded={openIndex === i}
                onClick={() => setOpenIndex(openIndex === i ? null : i)}
                className="flex w-full items-center justify-between px-6 py-4 text-left"
              >
                <span className="text-sm font-medium text-foreground">{faq.question}</span>
                <ChevronDown
                  className={cn(
                    "h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-200",
                    openIndex === i && "rotate-180",
                  )}
                />
              </button>
              {openIndex === i && (
                <div className="border-t border-border px-6 pb-5 pt-3.5 text-sm leading-relaxed text-muted-foreground">
                  {faq.answer}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
