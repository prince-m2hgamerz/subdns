"use client";

import { useState } from "react";
import Link from "next/link";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { CodeBlock } from "@/components/docs/code-block";
import { ArrowRight, Code2, Key, ShieldCheck, Webhook } from "lucide-react";

type LanguageKey = "typescript" | "python" | "go" | "curl";

const LANGUAGE_TABS: { id: LanguageKey; label: string; install: string; badge: string }[] = [
  { id: "typescript", label: "TypeScript / Node", install: "npm install @subdns/sdk", badge: "v1.2.0" },
  { id: "python", label: "Python 3.9+", install: "pip install -e ./packages/sdk-python", badge: "Zero-deps" },
  { id: "go", label: "Go 1.21+", install: "go get github.com/prince-m2hgamerz/subdns-go", badge: "Stdlib" },
  { id: "curl", label: "cURL / REST", install: "Bearer subdns_...", badge: "HTTP/JSON" },
];

const SNIPPETS: Record<LanguageKey, { filename: string; lang: string; code: string }> = {
  typescript: {
    filename: "subdns-setup.ts",
    lang: "typescript",
    code: `import { SubDNS, AuthenticationError, RateLimitError } from "@subdns/sdk";

const subdns = new SubDNS({
  apiKey: process.env.SUBDNS_API_KEY!, // begins with subdns_
});

try {
  const { domains, defaultDomain } = await subdns.domains.list();
  const rootDomain = defaultDomain ?? domains[0];

  const sub = await subdns.subdomains.create({
    name: "app-staging",
    domain: rootDomain,
    type: "CNAME",
    target: "cname.vercel-dns.com",
    proxied: false,
  });

  const record = await subdns.dns.create({
    subdomainId: sub.id,
    type: "TXT",
    name: "_verify",
    content: "subdns-domain-proof=1",
    ttl: 300,
  });

  console.log("Created subdomain:", sub.id, "DNS record:", record.id);
} catch (err) {
  if (err instanceof AuthenticationError) {
    console.error("Invalid SUBDNS_API_KEY");
  } else if (err instanceof RateLimitError) {
    console.error("Retry after seconds:", err.retryAfterSeconds);
  }
}`,
  },
  python: {
    filename: "subdns_setup.py",
    lang: "python",
    code: `import os
from subdns import SubDNS, SubdnsError

client = SubDNS(api_key=os.environ["SUBDNS_API_KEY"])

try:
    domains = client.domains.list()
    root_domain = domains.get("defaultDomain") or domains["domains"][0]

    sub = client.subdomains.create(
        name="app-staging",
        domain=root_domain,
        record_type="CNAME",
        target="cname.vercel-dns.com",
        proxied=False,
    )

    rec = client.dns.create(
        subdomain_id=sub["id"],
        record_type="TXT",
        name="_verify",
        content="subdns-domain-proof=1",
        ttl=300,
    )

    print("Subdomain:", sub["id"], "Record:", rec["id"])
except SubdnsError as exc:
    print(f"API error {exc.status}: {exc.message}")`,
  },
  go: {
    filename: "main.go",
    lang: "go",
    code: `package main

import (
	"context"
	"fmt"
	"os"

	subdns "github.com/prince-m2hgamerz/subdns-go"
)

func main() {
	client, err := subdns.NewClient(os.Getenv("SUBDNS_API_KEY"))
	if err != nil {
		panic(err)
	}

	ctx := context.Background()
	domains, err := client.ListDomains(ctx)
	if err != nil {
		panic(err)
	}

	sub, err := client.CreateSubdomain(ctx, subdns.CreateSubdomainRequest{
		Name:   "app-staging",
		Domain: domains.Domains[0],
		Type:   "CNAME",
		Target: "cname.vercel-dns.com",
	})
	if err != nil {
		panic(err)
	}

	fmt.Printf("Created %s.%s (id=%s)\\n", sub.Name, sub.Domain, sub.ID)
}`,
  },
  curl: {
    filename: "terminal.sh",
    lang: "bash",
    code: `export SUBDNS_API_KEY="subdns_your_token_here"

# List your active root domains
curl -sS https://subdns.m2hio.in/api/domains \\
  -H "Authorization: Bearer $SUBDNS_API_KEY"

# Claim a subdomain
curl -sS -X POST https://subdns.m2hio.in/api/subdomains \\
  -H "Authorization: Bearer $SUBDNS_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"name":"app-staging","domain":"m2hio.in","type":"CNAME","target":"cname.vercel-dns.com"}'

# Add a DNS record
curl -sS -X POST https://subdns.m2hio.in/api/dns \\
  -H "Authorization: Bearer $SUBDNS_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"subdomainId":"<SUBDOMAIN_ID>","type":"TXT","name":"_verify","content":"ok","ttl":300}'`,
  },
};

export default function DeveloperSdksPage() {
  const [activeLang, setActiveLang] = useState<LanguageKey>("typescript");
  const currentTab = LANGUAGE_TABS.find((t) => t.id === activeLang) ?? LANGUAGE_TABS[0];
  const currentSnippet = SNIPPETS[activeLang];

  return (
    <div className="min-w-0 space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-medium tracking-tight text-foreground">SDKs &amp; Libraries</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Production client libraries wired directly to SubDNS <code className="rounded bg-surface-subtle px-1 py-0.5 text-xs">/api/*</code> routes.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link href="/dashboard/api-keys" className={buttonVariants({ variant: "secondary", size: "sm" })}>
            <Key className="h-3.5 w-3.5" /> Create API Key
          </Link>
          <Link href="/docs/sdk" className={buttonVariants({ variant: "primary", size: "sm" })}>
            Full SDK Docs <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-sm font-medium">
              <Code2 className="h-4 w-4 text-[#3186ff]" /> Zero Runtime Deps
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs leading-relaxed text-muted-foreground">
            Uses native Fetch in TypeScript/Node 18+, stdlib <code className="text-foreground">urllib</code> in Python, and stdlib <code className="text-foreground">net/http</code> in Go.
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-sm font-medium">
              <ShieldCheck className="h-4 w-4 text-emerald-600" /> Auto-Retries &amp; Typed Errors
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs leading-relaxed text-muted-foreground">
            Automatic exponential backoff on <code className="text-foreground">429</code> and 5xx plus typed subclasses for clean error handling.
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-sm font-medium">
              <Webhook className="h-4 w-4 text-violet-600" /> Webhook Signature Helper
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs leading-relaxed text-muted-foreground">
            Built-in constant-time HMAC-SHA256 verification for <code className="text-foreground">X-SubDNS-Signature-256</code> headers.
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="space-y-4">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle>Interactive Quickstart</CardTitle>
              <CardDescription>Authenticate with any <code className="rounded bg-surface-subtle px-1 py-0.5 text-xs">subdns_...</code> API token.</CardDescription>
            </div>
            <Badge variant="outline" className="w-fit font-mono text-xs">
              {currentTab.badge}
            </Badge>
          </div>
          <div className="flex flex-wrap gap-2">
            {LANGUAGE_TABS.map((tab) => {
              const active = tab.id === activeLang;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveLang(tab.id)}
                  className={
                    active
                      ? "rounded-full bg-primary px-4 py-1.5 text-xs font-medium text-primary-foreground transition-colors"
                      : "rounded-full border border-border bg-surface-subtle px-4 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
                  }
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </CardHeader>
        <CardContent className="min-w-0 space-y-3">
          {activeLang !== "curl" && (
            <CodeBlock
              code={currentTab.install}
              language="bash"
              filename={`Install (${currentTab.label})`}
            />
          )}
          <CodeBlock
            code={currentSnippet.code}
            language={currentSnippet.lang}
            filename={currentSnippet.filename}
          />
        </CardContent>
      </Card>
    </div>
  );
}
