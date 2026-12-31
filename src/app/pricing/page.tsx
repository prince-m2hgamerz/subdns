import type { Metadata } from "next";
import { PricingPage } from "./pricing-client";
import { getLivePlans } from "@/lib/plans-server";
import { safeJsonLd } from "@/lib/utils";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Pricing — SubDNS",
  description:
    "Every developer deserves a free subdomain. Start with Bronze, upgrade when you need more. Simple pricing, no surprises.",
  alternates: { canonical: "https://subdns.m2hio.in/pricing" },
};

export default async function Page() {
  const plans = await getLivePlans();
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: "SubDNS Subdomain Plans",
    description:
      "Every developer deserves a free subdomain. Start with Bronze, upgrade when you need more.",
    url: "https://subdns.m2hio.in/pricing",
    offers: plans.map((plan) => ({
      "@type": "Offer",
      name: plan.name,
      price: String(plan.price),
      priceCurrency: "INR",
      description: `${plan.description} (${plan.maxSubdomains} subdomains, ${plan.maxDnsRecords} DNS records)`,
    })),
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLd(jsonLd) }}
      />
      <PricingPage />
    </>
  );
}
