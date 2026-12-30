"use client";

import { useState } from "react";
import Link from "next/link";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Copy, Check } from "lucide-react";

interface Sdk {
  name: string;
  install: string;
  desc: string;
}

const sdks: Sdk[] = [
  {
    name: "Node.js / TypeScript",
    install: "npm install subdns-sdk",
    desc: "Native async/await support with full TypeScript types. Works with Node 18+ and all modern frameworks.",
  },
  {
    name: "Python",
    install: "pip install subdns-sdk",
    desc: "Async and sync clients. Type-annotated, compatible with Python 3.9+ and frameworks like FastAPI.",
  },
  {
    name: "Go",
    install: "go get github.com/subdns/sdk-go",
    desc: "Idiomatic Go client with context support, connection pooling, and retry logic built in.",
  },
  {
    name: "Rust",
    install: "cargo add subdns-sdk",
    desc: "High-performance async client leveraging hyper and tokio for maximum throughput.",
  },
  {
    name: "curl",
    install:
      "# No install required — just curl!\ncurl -H \"Authorization: Bearer sdns_xxx\" \\\n  https://subdns.m2hio.in/api/v1/subdomains",
    desc: "Quick test any endpoint directly from your terminal using curl.",
  },
];

function CodeBlock({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="group relative">
      <div className="absolute right-2 top-2 z-10">
        <Button
          variant="secondary"
          size="icon-sm"
          aria-label="Copy install command"
          onClick={() => {
            navigator.clipboard.writeText(code);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          }}
        >
          {copied ? <Check className="h-3.5 w-3.5 text-success" /> : <Copy className="h-3.5 w-3.5" />}
        </Button>
      </div>
      <pre className="overflow-x-auto rounded-xl bg-surface-subtle p-4 pr-12 font-mono text-xs leading-relaxed sm:text-sm">
        <code>{code}</code>
      </pre>
    </div>
  );
}

export default function SdksPage() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-medium tracking-tight">SDKs &amp; Libraries</h1>
        <p className="mt-1 text-sm text-muted-foreground">Official client libraries maintained by the SubDNS team.</p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        {sdks.map((sdk) => (
          <Card key={sdk.name} className="sm:col-span-2 xl:col-span-1">
            <CardHeader>
              <CardTitle className="text-base">{sdk.name}</CardTitle>
              <CardDescription>{sdk.desc}</CardDescription>
            </CardHeader>
            <CardContent>
              <CodeBlock code={sdk.install} />
            </CardContent>
          </Card>
        ))}
      </div>

      <p className="text-center text-xs text-muted-foreground">
        Need help choosing an SDK? See the{" "}
        <Link href="/docs/sdk" className="text-accent underline underline-offset-4">
          SDK documentation
        </Link>
        .
      </p>
    </div>
  );
}
