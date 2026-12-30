"use client";

import { useState } from "react";
import Link from "next/link";
import { Package } from "lucide-react";
import { CodeBlock } from "@/components/docs/code-block";
import { cn } from "@/lib/utils";

type Lang = "ts" | "python" | "go";

const INSTALL_BY_LANG: Record<Lang, string> = {
  ts: "npm install @subdns/sdk",
  python: "pip install subdns",
  go: "go get github.com/subdns/sdk-go",
};

const QUICKSTART_BY_LANG: Record<Lang, string> = {
  ts: `import { SubDNS } from "@subdns/sdk";

const subdns = new SubDNS({
  apiKey: process.env.SUBDNS_API_KEY!,
});

// Claim a subdomain
const subdomain = await subdns.subdomains.create({ name: "my-app" });

// Add a proxied A record
await subdns.dns.create({
  subdomainId: subdomain.id,
  type: "A",
  name: "@",
  content: "192.0.2.42",
  proxied: true,
});`,
  python: `import os
from subdns import SubDNS

client = SubDNS(api_key=os.environ["SUBDNS_API_KEY"])

subdomain = client.subdomains.create(name="my-app")
client.dns.create(
    subdomain_id=subdomain.id,
    type="A",
    name="@",
    content="192.0.2.42",
    proxied=True,
)`,
  go: `package main

import (
  "os"
  "github.com/subdns/sdk-go"
)

func main() {
  client := subdns.NewClient(os.Getenv("SUBDNS_API_KEY"))
  sub, _ := client.Subdomains.Create(subdns.CreateSubdomainInput{Name: "my-app"})
  _, _ = client.DNS.Create(subdns.CreateDNSInput{
    SubdomainID: sub.ID,
    Type:        "A",
    Name:        "@",
    Content:     "192.0.2.42",
    Proxied:     true,
  })
}`,
};

const DIRECT_FETCH_TS = `// Zero-dependency TypeScript helper against SubDNS REST API
const BASE_URL = "https://subdns.m2hio.in";

export async function createDnsRecord(apiKey: string, payload: {
  subdomainId: string;
  type: "A" | "AAAA" | "CNAME" | "MX" | "TXT" | "NS";
  name: string;
  content: string;
  ttl?: number;
  proxied?: boolean;
}) {
  const res = await fetch(\`\${BASE_URL}/api/dns\`, {
    method: "POST",
    headers: {
      Authorization: \`Bearer \${apiKey}\`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await res.text());
  return res.json();
}`;

export default function SdkDocsPage() {
  const [lang, setLang] = useState<Lang>("ts");

  return (
    <article className="space-y-10">
      <header className="space-y-4">
        <span className="inline-flex items-center gap-2 rounded-full bg-[#bbe2ff]/55 px-3 py-1 font-mono text-xs font-medium text-[#1b4999]">
          <Package className="h-3.5 w-3.5" />
          Official Client Patterns
        </span>
        <h1 className="text-3xl font-medium tracking-[-0.03em] text-foreground sm:text-5xl">
          SubDNS SDK &amp; Typed Client
        </h1>
        <p className="max-w-2xl text-base leading-relaxed text-muted-foreground sm:text-lg">
          Integrate SubDNS subdomain provisioning and DNS automation into
          Node.js, Python, Go, or zero-dependency Edge runtimes.
        </p>
      </header>

      <section aria-labelledby="sdk-setup" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2
            id="sdk-setup"
            className="text-xl font-medium tracking-tight text-foreground sm:text-2xl"
          >
            Quickstart by Language
          </h2>
          <div className="inline-flex rounded-full border border-border bg-surface p-1">
            {(
              [
                { id: "ts", label: "TypeScript" },
                { id: "python", label: "Python" },
                { id: "go", label: "Go" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setLang(opt.id)}
                className={cn(
                  "rounded-full px-3.5 py-1 text-xs font-medium transition-colors",
                  lang === opt.id
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <CodeBlock
          code={INSTALL_BY_LANG[lang]}
          language="bash"
          filename="Install"
        />
        <CodeBlock
          code={QUICKSTART_BY_LANG[lang]}
          language={lang}
          filename="Provision a subdomain & DNS record"
        />
      </section>

      <section aria-labelledby="fetch-client" className="space-y-3">
        <h2
          id="fetch-client"
          className="text-xl font-medium tracking-tight text-foreground sm:text-2xl"
        >
          Zero-Dependency Edge / Fetch Helper
        </h2>
        <p className="text-sm leading-relaxed text-muted-foreground">
          Running in Cloudflare Workers, Next.js Route Handlers, or Deno? You
          can call the{" "}
          <Link href="/docs/api" className="text-[#3186ff] hover:underline">
            SubDNS REST API
          </Link>{" "}
          directly using standard{" "}
          <code className="rounded bg-secondary px-1.5 py-0.5 font-mono text-xs text-foreground">
            fetch
          </code>{" "}
          with zero extra packages.
        </p>
        <CodeBlock
          code={DIRECT_FETCH_TS}
          language="typescript"
          filename="subdns-client.ts"
        />
      </section>
    </article>
  );
}
