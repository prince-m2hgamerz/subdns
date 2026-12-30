import type { Metadata } from "next";
import Link from "next/link";
import { Navbar } from "@/components/landing/navbar";
import { Footer } from "@/components/landing/footer";
import { Button } from "@/components/ui/button";
import { Shield, Lock, Eye, Server, Key, FileCheck } from "lucide-react";

export const metadata: Metadata = {
  title: "Security — SubDNS",
  description:
    "SubDNS takes security seriously. Learn about our encryption practices, infrastructure security, compliance certifications, and how we protect your data.",
};

const practices = [
  {
    icon: Lock,
    title: "Encryption at Rest & In Transit",
    description:
      "All data is encrypted using AES-256 at rest and TLS 1.3 in transit. Your DNS records, account data, and API tokens are protected end-to-end.",
  },
  {
    icon: Key,
    title: "API Token Authentication",
    description:
      "All API and CLI access requires scoped API tokens. Tokens can be created with specific permissions and revoked individually at any time.",
  },
  {
    icon: Eye,
    title: "Minimal Data Collection",
    description:
      "We only collect data necessary to provide our service. No unnecessary tracking — see our Privacy Policy for full details.",
  },
  {
    icon: Server,
    title: "Cloudflare Edge Infrastructure",
    description:
      "SubDNS runs on Cloudflare's global network. Every proxied request passes through DDoS mitigation, WAF, and edge TLS.",
  },
  {
    icon: Shield,
    title: "Automatic SSL/TLS",
    description:
      "Every subdomain gets free, auto-renewing SSL/TLS certificates via Cloudflare. HTTPS is enabled by default — no configuration required.",
  },
  {
    icon: FileCheck,
    title: "Regular Audits",
    description:
      "We conduct regular security audits, dependency scans, and automated abuse monitoring across all subdomains.",
  },
];

const complianceCards = [
  {
    title: "TLS 1.3 & Cipher Suites",
    body: "All connections to SubDNS require TLS 1.2 or 1.3. We enforce strong cipher suites and disable deprecated protocols. Certificate management is automated through Cloudflare — every subdomain receives a certificate that renews automatically before expiration.",
  },
  {
    title: "Data Storage & Encryption",
    body: "Account data, DNS record configurations, and API tokens are stored encrypted at rest. API tokens are hashed before storage — plaintext tokens are shown only once at creation. We do not inspect traffic flowing through your subdomains.",
  },
  {
    title: "Network & Edge Security",
    body: "Proxied subdomains pass through Cloudflare's Web Application Firewall (WAF), DDoS mitigation, and bot management before reaching origin servers. We enforce rate limiting on all API endpoints to prevent abuse.",
  },
  {
    title: "Service Level & Uptime",
    body: "DNS resolution for your subdomains is handled by Cloudflare's global anycast network. Real-time status monitoring and incident updates are available at /status.",
  },
];

export default function SecurityPage() {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <Navbar />
      <main className="pt-14">
        <section className="section-pad">
          <div className="container-marketing">
            <div className="mx-auto max-w-3xl text-center">
              <h1 className="display-xl text-foreground">Security</h1>
              <p className="mt-5 text-base leading-relaxed text-muted-foreground sm:text-lg">
                Your data and infrastructure are our responsibility. We build SubDNS with security at every layer.
              </p>
            </div>
          </div>
        </section>

        <section className="section-pad border-t border-border">
          <div className="container-marketing">
            <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {practices.map((p) => (
                <div key={p.title} className="rounded-3xl border border-border bg-surface p-7">
                  <div className="mb-4 flex h-10 w-10 items-center justify-center rounded-xl border border-border bg-card text-foreground">
                    <p.icon className="h-5 w-5" />
                  </div>
                  <h2 className="text-lg font-medium text-foreground">{p.title}</h2>
                  <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{p.description}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="section-pad border-t border-border">
          <div className="container-marketing">
            <div className="mx-auto max-w-3xl">
              <h2 className="display-md text-foreground">Infrastructure &amp; Compliance</h2>
              <div className="mt-8 space-y-4">
                {complianceCards.map((item) => (
                  <div key={item.title} className="rounded-2xl border border-border bg-surface p-6">
                    <h3 className="text-base font-medium text-foreground">{item.title}</h3>
                    <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{item.body}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        <section className="section-pad border-t border-border">
          <div className="container-marketing">
            <div className="mx-auto max-w-2xl space-y-4">
              <h2 className="display-sm text-foreground">Responsible Disclosure</h2>
              <p className="text-base leading-relaxed text-muted-foreground">
                If you discover a security vulnerability in SubDNS, we encourage you to report it responsibly. We commit to acknowledging your report within 24 hours and working with you to resolve the issue promptly.
              </p>
              <p className="text-base leading-relaxed text-muted-foreground">
                Please report security issues to{" "}
                <Link
                  href="mailto:security@subdns.m2hio.in"
                  className="font-medium text-foreground underline underline-offset-4 hover:opacity-80"
                >
                  security@subdns.m2hio.in
                </Link>
                .
              </p>
            </div>
          </div>
        </section>

        <section className="section-pad border-t border-border">
          <div className="container-marketing">
            <div className="mx-auto max-w-2xl text-center">
              <h2 className="display-md text-foreground">Questions?</h2>
              <p className="mt-4 text-base text-muted-foreground">
                Have a security question or want to learn more about our practices? We&apos;d love to hear from you.
              </p>
              <div className="mt-8">
                <Link href="/contact">
                  <Button variant="primary" size="lg">Contact us</Button>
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
