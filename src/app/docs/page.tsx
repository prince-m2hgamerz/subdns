import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowRight,
  BookOpen,
  Code2,
  Globe,
  Package,
  ShieldCheck,
  Terminal,
  Zap,
} from "lucide-react";
import { CodeBlock } from "@/components/docs/code-block";
import { DOCS_NAV_GROUPS } from "@/lib/docs-nav";

export const metadata: Metadata = {
  title: "Documentation — SubDNS",
  description:
    "Learn how to claim your free corner of the internet, manage DNS records, and automate everything with the SubDNS API.",
  alternates: { canonical: "https://subdns.m2hio.in/docs" },
};

const QUICKSTART_CLI = `# 1. Authenticate with your SubDNS account
npx subdns login

# 2. Claim a subdomain on m2hio.in
npx subdns create my-app

# 3. Point it to your server or deployment
npx subdns dns add my-app --type A --value 192.0.2.42 --proxied`;

const QUICKSTART_CURL = `curl -X POST https://subdns.m2hio.in/api/subdomains \\
  -H "Authorization: Bearer subdns_your_api_key" \\
  -H "Content-Type: application/json" \\
  -d '{ "name": "my-app" }'`;

const RECORD_TYPES = [
  { type: "A", purpose: "Maps hostname to an IPv4 address", example: "192.0.2.42" },
  { type: "AAAA", purpose: "Maps hostname to an IPv6 address", example: "2001:db8::1" },
  { type: "CNAME", purpose: "Aliases one hostname to another target", example: "cname.vercel-dns.com" },
  { type: "MX", purpose: "Routes inbound email to a mail server", example: "10 mail.m2hio.in" },
  { type: "TXT", purpose: "Holds verification tokens, SPF, DKIM, DMARC", example: "v=spf1 ~all" },
  { type: "NS", purpose: "Delegates DNS resolution to nameservers", example: "ns1.example.com" },
  { type: "SRV", purpose: "Specifies host & port for services", example: "0 5 5060 sip.m2hio.in" },
  { type: "CAA", purpose: "Restricts which CAs can issue SSL certs", example: "0 issue \"letsencrypt.org\"" },
];

export default function DocsPage() {
  return (
    <article className="space-y-12">
      <header className="space-y-4">
        <span className="inline-flex items-center gap-2 rounded-full bg-[#bbe2ff]/55 px-3 py-1 text-xs font-medium text-[#1b4999]">
          <BookOpen className="h-3.5 w-3.5" />
          SubDNS Documentation
        </span>
        <h1 className="text-3xl font-medium tracking-[-0.03em] text-foreground sm:text-5xl">
          Build on <span className="font-mono text-[#3186ff]">m2hio.in</span>{" "}
          in minutes
        </h1>
        <p className="max-w-2xl text-base leading-relaxed text-muted-foreground sm:text-lg">
          SubDNS gives developers free subdomains with complete DNS record
          management, Cloudflare edge proxying, automatic SSL, dynamic DNS,
          webhooks, a CLI, and a REST API.
        </p>
      </header>

      {/* Primary Entry Cards */}
      <section aria-labelledby="docs-paths">
        <h2
          id="docs-paths"
          className="text-xl font-medium tracking-tight text-foreground sm:text-2xl"
        >
          Choose your workflow
        </h2>
        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Link
            href="/docs/tutorials/getting-started"
            className="agy-frosted-card group rounded-2xl p-5 transition-transform hover:-translate-y-0.5"
          >
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-[#bbe2ff]/60 text-[#3186ff]">
              <Zap className="h-4 w-4" />
            </div>
            <h3 className="mt-4 flex items-center justify-between text-base font-medium text-foreground">
              Quickstart Guide
              <ArrowRight className="h-4 w-4 text-muted-foreground transition-transform group-hover:translate-x-1" />
            </h3>
            <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
              Register an account, claim your first subdomain, and configure
              your initial A or CNAME record.
            </p>
          </Link>

          <Link
            href="/docs/api"
            className="agy-frosted-card group rounded-2xl p-5 transition-transform hover:-translate-y-0.5"
          >
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-[#bbe2ff]/60 text-[#3186ff]">
              <Code2 className="h-4 w-4" />
            </div>
            <h3 className="mt-4 flex items-center justify-between text-base font-medium text-foreground">
              REST API Reference
              <ArrowRight className="h-4 w-4 text-muted-foreground transition-transform group-hover:translate-x-1" />
            </h3>
            <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
              Automate subdomains, DNS records, DDNS updates, webhooks, and
              uptime monitors with HTTP requests.
            </p>
          </Link>

          <Link
            href="/docs/cli"
            className="agy-frosted-card group rounded-2xl p-5 transition-transform hover:-translate-y-0.5"
          >
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-[#bbe2ff]/60 text-[#3186ff]">
              <Terminal className="h-4 w-4" />
            </div>
            <h3 className="mt-4 flex items-center justify-between text-base font-medium text-foreground">
              SubDNS CLI
              <ArrowRight className="h-4 w-4 text-muted-foreground transition-transform group-hover:translate-x-1" />
            </h3>
            <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
              Manage DNS directly from bash, zsh, PowerShell, or CI/CD runners
              via <code className="font-mono">@subdns/cli</code>.
            </p>
          </Link>

          <Link
            href="/docs/sdk"
            className="agy-frosted-card group rounded-2xl p-5 transition-transform hover:-translate-y-0.5"
          >
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-[#bbe2ff]/60 text-[#3186ff]">
              <Package className="h-4 w-4" />
            </div>
            <h3 className="mt-4 flex items-center justify-between text-base font-medium text-foreground">
              TypeScript &amp; Multi-Language SDK
              <ArrowRight className="h-4 w-4 text-muted-foreground transition-transform group-hover:translate-x-1" />
            </h3>
            <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
              Type-safe client helpers and typed response shapes for Node.js,
              Python, and Go workflows.
            </p>
          </Link>
        </div>
      </section>

      {/* Quickstart Snippet */}
      <section aria-labelledby="docs-quickstart">
        <h2
          id="docs-quickstart"
          className="text-xl font-medium tracking-tight text-foreground sm:text-2xl"
        >
          60-second quickstart
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          Use the interactive CLI or send a direct REST request using an API key
          created in{" "}
          <Link href="/developer" className="text-[#3186ff] hover:underline">
            Developer Settings
          </Link>
          .
        </p>

        <CodeBlock
          code={QUICKSTART_CLI}
          language="bash"
          filename="Terminal — CLI quickstart"
        />
        <CodeBlock
          code={QUICKSTART_CURL}
          language="bash"
          filename="cURL — Create a subdomain via REST API"
        />
      </section>

      {/* DNS Record Types Reference Table */}
      <section aria-labelledby="docs-record-types">
        <h2
          id="docs-record-types"
          className="text-xl font-medium tracking-tight text-foreground sm:text-2xl"
        >
          Supported DNS record types
        </h2>
        <p className="mt-2 text-sm text-muted-foreground">
          Every subdomain supports standard DNS records propagated globally via
          Cloudflare DNS.
        </p>
        <div className="mt-4 overflow-hidden rounded-2xl border border-border">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[520px] text-left text-sm">
              <thead className="border-b border-border bg-surface text-xs uppercase text-muted-foreground">
                <tr>
                  <th className="px-4 py-3 font-medium">Type</th>
                  <th className="px-4 py-3 font-medium">Purpose</th>
                  <th className="px-4 py-3 font-medium">Example Value</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/80">
                {RECORD_TYPES.map((r) => (
                  <tr key={r.type} className="hover:bg-surface/60">
                    <td className="px-4 py-3 font-mono text-xs font-semibold text-[#3186ff]">
                      {r.type}
                    </td>
                    <td className="px-4 py-3 text-foreground/90">
                      {r.purpose}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-muted-foreground">
                      {r.example}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* Complete Tutorial Directory */}
      <section aria-labelledby="docs-tutorials-dir">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2
            id="docs-tutorials-dir"
            className="text-xl font-medium tracking-tight text-foreground sm:text-2xl"
          >
            All guides &amp; tutorials
          </h2>
          <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
            <ShieldCheck className="h-3.5 w-3.5 text-[#3186ff]" />
            Updated for SubDNS v1
          </span>
        </div>

        <div className="mt-5 space-y-6">
          {DOCS_NAV_GROUPS.map((group) => (
            <div key={group.title} className="space-y-2.5">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-subtle-foreground">
                {group.title}
              </h3>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {group.items.map((item) => (
                  <Link
                    key={item.href}
                    href={item.href}
                    className="agy-secondary-tile group flex items-center justify-between gap-3 rounded-2xl px-4 py-3.5"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <Globe className="h-4 w-4 shrink-0 text-[#3186ff]" />
                      <span className="truncate text-sm font-medium text-foreground">
                        {item.title}
                      </span>
                    </div>
                    <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-foreground" />
                  </Link>
                ))}
              </div>
            </div>
          ))}
        </div>
      </section>
    </article>
  );
}
