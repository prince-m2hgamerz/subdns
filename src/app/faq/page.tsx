import type { Metadata } from "next";
import Script from "next/script";
import { Navbar } from "@/components/landing/navbar";
import { Footer } from "@/components/landing/footer";
import { safeJsonLd } from "@/lib/utils";

export const metadata: Metadata = {
  title: "FAQ — SubDNS",
  description:
    "Frequently asked questions about SubDNS free subdomain service, Cloudflare integration, DNS management, and security.",
  alternates: { canonical: "https://subdns.m2hio.in/faq" },
};

const faqs = [
  {
    q: "What is SubDNS?",
    a: "SubDNS is a free subdomain registration service powered by Cloudflare. We let you claim a subdomain under subdns.m2hio.in and manage its DNS records through a web dashboard, CLI, or API.",
  },
  {
    q: "Is SubDNS really free?",
    a: "Yes. Subdomain registration and DNS management through our Cloudflare integration are completely free on Bronze. There are no hidden charges or trial periods.",
  },
  {
    q: "How do I create a subdomain?",
    a: "Sign in with your Google or GitHub account, choose an available subdomain name, and configure your DNS records (A, AAAA, CNAME, TXT, MX, NS). Your subdomain is live in seconds.",
  },
  {
    q: "What DNS record types do you support?",
    a: "We support A, AAAA, CNAME, TXT, MX, NS, SRV, and CAA records — covering everything from basic web hosting to advanced email and service configurations.",
  },
  {
    q: "Can I use my own domain instead of a subdomain?",
    a: "SubDNS focuses on providing free subdomains under m2hio.in, and also supports verifying custom domains from your dashboard.",
  },
  {
    q: "How does SubDNS work with Cloudflare?",
    a: "All DNS records are managed through Cloudflare's edge network, giving you fast DNS resolution, DDoS protection, and global CDN caching automatically.",
  },
  {
    q: "Do you offer a CLI tool?",
    a: "Yes. Our CLI lets you manage subdomains and DNS records from the terminal. Install it with npm and automate your infrastructure.",
  },
  {
    q: "Is there an API?",
    a: "Yes. Our REST API supports subdomain creation, DNS management, and TTL configuration. API keys are available on your dashboard.",
  },
  {
    q: "How do I secure my subdomain?",
    a: "We recommend using strong TXT records for SPF/DKIM/DMARC, enabling DNSSEC, keeping TTLs low during migrations, and monitoring your DNS logs for unauthorized changes.",
  },
  {
    q: "What happens if I violate the Acceptable Use Policy?",
    a: "Subdomains used for phishing, malware, spam, or illegal activity are suspended immediately. Repeat violations result in permanent account termination.",
  },
  {
    q: "Can I transfer my subdomain to another DNS provider?",
    a: "Subdomains under m2hio.in are managed through SubDNS and Cloudflare, or delegated via NS records. If you need full registrar portability, we recommend registering your own domain.",
  },
  {
    q: "How do I delete my account?",
    a: "You can delete your account from the dashboard settings page, which removes all your subdomains and DNS records. Contact support if you need assistance.",
  },
  {
    q: "How many subdomains can I create?",
    a: "Free Bronze accounts include up to 10 subdomains. Silver includes 50, Gold includes 250, and Enterprise offers custom limits.",
  },
  {
    q: "How long does DNS propagation take?",
    a: "Because SubDNS runs on Cloudflare's edge network, DNS changes typically propagate globally within 30 to 60 seconds. We recommend setting TTL values as low as 60–300 seconds during active development.",
  },
  {
    q: "Does SubDNS support DNSSEC?",
    a: "Yes. DNSSEC adds a cryptographic layer of trust to your DNS records, protecting against spoofing and cache poisoning.",
  },
  {
    q: "Can I share subdomains with my team?",
    a: "You can delegate DNS management using NS records or upgrade to Gold / Enterprise for team workspaces and dedicated controls.",
  },
  {
    q: "Are there rate limits on the API?",
    a: "API requests are rate limited to 60 requests per minute per API key, with rate limit headers included in responses.",
  },
  {
    q: "Do you monitor subdomains for abuse?",
    a: "Yes. We scan subdomains continuously for phishing, malware, and policy violations to protect users and domain reputation.",
  },
  {
    q: "Can I migrate my existing DNS records to SubDNS?",
    a: "Yes. You can import records in bulk via the dashboard or CLI using JSON or BIND-style record exports.",
  },
];

const faqSchema = {
  "@context": "https://schema.org",
  "@type": "FAQPage",
  mainEntity: faqs.map((faq) => ({
    "@type": "Question",
    name: faq.q,
    acceptedAnswer: {
      "@type": "Answer",
      text: faq.a,
    },
  })),
};

export default function FAQPage() {
  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <Script
        id="faq-schema"
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLd(faqSchema) }}
      />
      <Navbar />
      <main className="flex-1 pt-14">
        <section className="section-pad">
          <div className="container-marketing">
            <div className="mx-auto max-w-3xl">
              <h1 className="display-lg text-foreground">Frequently asked questions</h1>
              <p className="mt-4 text-base text-muted-foreground sm:text-lg">
                Everything you need to know about SubDNS.
              </p>

              <div className="mt-12 space-y-4">
                {faqs.map((faq) => (
                  <section
                    key={faq.q}
                    className="rounded-2xl border border-border bg-surface p-6"
                  >
                    <h2 className="text-base font-medium text-foreground">{faq.q}</h2>
                    <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                      {faq.a}
                    </p>
                  </section>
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
