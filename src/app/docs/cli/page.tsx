"use client";

import { useState } from "react";
import Link from "next/link";
import { Terminal } from "lucide-react";
import { CodeBlock } from "@/components/docs/code-block";
import { cn } from "@/lib/utils";

type PkgManager = "npm" | "pnpm" | "yarn" | "npx";

const INSTALL_SNIPPETS: Record<PkgManager, string> = {
  npx: "npx subdns login",
  npm: "npm install -g @subdns/cli",
  pnpm: "pnpm add -g @subdns/cli",
  yarn: "yarn global add @subdns/cli",
};

const COMMAND_EXAMPLES = [
  {
    id: "auth",
    title: "Authentication",
    desc: "Authenticate interactively in your browser or supply a scoped API key in CI/CD environments.",
    code: `# Interactive browser login
subdns login

# Non-interactive CI/CD auth via env var
export SUBDNS_API_KEY="subdns_your_api_key"
subdns whoami`,
  },
  {
    id: "subdomains",
    title: "Claim & Inspect Subdomains",
    desc: "Create new subdomains on m2hio.in, check active status, or remove unused names.",
    code: `# Claim my-app.m2hio.in
subdns create my-app

# List your claimed subdomains as JSON
subdns list --json

# Inspect full subdomain details
subdns info my-app`,
  },
  {
    id: "dns-records",
    title: "Manage DNS Records",
    desc: "Add, update, or remove A, AAAA, CNAME, MX, and TXT records directly from the terminal.",
    code: `# Point apex to your server IP with Cloudflare proxy enabled
subdns dns add my-app --type A --name @ --value 192.0.2.42 --proxied

# Add a CNAME for www
subdns dns add my-app --type CNAME --name www --value cname.vercel-dns.com

# Add verification TXT record
subdns dns add my-app --type TXT --name _verify --value "subdns-check=ok"

# List all records for a subdomain
subdns dns list my-app`,
  },
  {
    id: "ci-cd",
    title: "GitHub Actions Example",
    desc: "Automatically provision preview subdomains or update staging DNS records on push.",
    code: `- name: Update staging DNS
  env:
    SUBDNS_API_KEY: \${{ secrets.SUBDNS_API_KEY }}
  run: |
    npx subdns dns add staging \\
      --type CNAME \\
      --name @ \\
      --value \${{ steps.deploy.outputs.url }}`,
  },
];

const CLI_FLAGS = [
  { flag: "--type, -t", desc: "DNS record type (A, AAAA, CNAME, MX, TXT, NS, SRV, CAA)" },
  { flag: "--name, -n", desc: "Record host label (@ for apex, or subdomain prefix like www)" },
  { flag: "--value, -v", desc: "Target IP, hostname, or TXT payload" },
  { flag: "--ttl", desc: "TTL in seconds (use 1 for automatic Cloudflare TTL)" },
  { flag: "--proxied", desc: "Enable Cloudflare orange-cloud proxy (A, AAAA, CNAME)" },
  { flag: "--priority", desc: "Priority value for MX and SRV records" },
  { flag: "--json", desc: "Emit machine-readable JSON output for scripts" },
];

export default function CliDocsPage() {
  const [pkg, setPkg] = useState<PkgManager>("npx");

  return (
    <article className="space-y-10">
      <header className="space-y-4">
        <span className="inline-flex items-center gap-2 rounded-full bg-[#bbe2ff]/55 px-3 py-1 font-mono text-xs font-medium text-[#1b4999]">
          <Terminal className="h-3.5 w-3.5" />
          @subdns/cli
        </span>
        <h1 className="text-3xl font-medium tracking-[-0.03em] text-foreground sm:text-5xl">
          SubDNS CLI
        </h1>
        <p className="max-w-2xl text-base leading-relaxed text-muted-foreground sm:text-lg">
          Manage your subdomains and DNS records without leaving your terminal
          or CI/CD pipeline.
        </p>
      </header>

      <section aria-labelledby="install" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2
            id="install"
            className="text-xl font-medium tracking-tight text-foreground sm:text-2xl"
          >
            Installation
          </h2>
          <div className="inline-flex rounded-full border border-border bg-surface p-1">
            {(["npx", "npm", "pnpm", "yarn"] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setPkg(m)}
                className={cn(
                  "rounded-full px-3 py-1 font-mono text-xs font-medium transition-colors",
                  pkg === m
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {m}
              </button>
            ))}
          </div>
        </div>
        <CodeBlock
          code={INSTALL_SNIPPETS[pkg]}
          language="bash"
          filename={`Install via ${pkg}`}
        />
      </section>

      <section aria-labelledby="commands" className="space-y-6">
        <h2
          id="commands"
          className="text-xl font-medium tracking-tight text-foreground sm:text-2xl"
        >
          Command Workflows
        </h2>

        {COMMAND_EXAMPLES.map((cmd) => (
          <div
            key={cmd.id}
            className="agy-frosted-card rounded-2xl p-5 sm:p-6"
          >
            <h3
              id={cmd.id}
              className="text-lg font-medium tracking-tight text-foreground"
            >
              {cmd.title}
            </h3>
            <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
              {cmd.desc}
            </p>
            <CodeBlock code={cmd.code} language="bash" filename={cmd.title} />
          </div>
        ))}
      </section>

      <section aria-labelledby="flags" className="space-y-3">
        <h2
          id="flags"
          className="text-xl font-medium tracking-tight text-foreground sm:text-2xl"
        >
          Common Flags &amp; Environment Variables
        </h2>
        <div className="overflow-hidden rounded-2xl border border-border">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[460px] text-left text-sm">
              <thead className="border-b border-border bg-surface text-xs uppercase text-muted-foreground">
                <tr>
                  <th className="px-4 py-3 font-medium">Flag</th>
                  <th className="px-4 py-3 font-medium">Description</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/80">
                {CLI_FLAGS.map((row) => (
                  <tr key={row.flag} className="hover:bg-surface/60">
                    <td className="px-4 py-3 font-mono text-xs font-medium text-[#3186ff]">
                      {row.flag}
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">
                      {row.desc}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        <p className="pt-2 text-sm text-muted-foreground">
          Looking for the full tutorial walkthrough? Read the{" "}
          <Link
            href="/docs/tutorials/cli-guide"
            className="font-medium text-[#3186ff] hover:underline"
          >
            CLI Workflows Guide
          </Link>
          .
        </p>
      </section>
    </article>
  );
}
