import type { Metadata } from "next";
import Link from "next/link";
import { CodeBlock } from "@/components/docs/code-block";
import { DocsPager } from "@/components/docs/pager";

export const metadata: Metadata = {
  title: "SDKs & Client Libraries — SubDNS Docs",
  description:
    "Install and use the official TypeScript, Python, and Go SubDNS SDKs to provision subdomains, manage DNS records, configure webhooks, and verify HMAC signatures.",
};

const TS_INSTALL = `npm install @subdns/sdk`;

const TS_QUICKSTART = `import { SubDNS, RateLimitError } from "@subdns/sdk";

const subdns = new SubDNS({
  apiKey: process.env.SUBDNS_API_KEY!, // begins with subdns_
  // baseUrl: "https://subdns.m2hio.in", // optional override for self-hosted
});

// 1. Discover available root domains
const { domains, defaultDomain } = await subdns.domains.list();
const rootDomain = defaultDomain ?? domains[0];

// 2. Claim a subdomain with edge proxy disabled or enabled
const sub = await subdns.subdomains.create({
  name: "my-service",
  domain: rootDomain,
  type: "CNAME",
  target: "edge.vercel-dns.com",
  proxied: false,
});

// 3. Create an additional DNS record on that subdomain
const txtRecord = await subdns.dns.create({
  subdomainId: sub.id,
  type: "TXT",
  name: "_verification",
  content: "subdns-verified=true",
  ttl: 300,
});

console.log("Provisioned:", sub.id, txtRecord.id);`;

const TS_NAMESPACES = `// Resource namespaces and flat helper methods are both supported:
const subs = await subdns.subdomains.list();
const detail = await subdns.subdomains.get(sub.id);
await subdns.subdomains.update(sub.id, { proxied: true });

// DNS records & propagation check
const records = await subdns.dns.list(sub.id);
await subdns.dns.update(txtRecord.id, { ttl: 600, content: "v=updated" });
const propagation = await subdns.dns.checkPropagation(
  txtRecord.id,
  \`\${sub.name}.\${sub.domain}\`,
);

// Webhooks, Uptime & Custom Domains
const hook = await subdns.webhooks.create({
  url: "https://hooks.example.com/subdns",
  events: ["subdomain.created", "dns.updated", "subdomain.down"],
  secret: process.env.WEBHOOK_SECRET,
});
await subdns.webhooks.test(hook.id);

await subdns.uptime.create({
  subdomainId: sub.id,
  label: "API Health",
  url: \`https://\${sub.name}.\${sub.domain}/health\`,
  checkInterval: 300,
});

// Account & Dynamic DNS
const { plan } = await subdns.user.getPlan();
const ddns = await subdns.ddns.update({
  hostname: \`\${sub.name}.\${sub.domain}\`,
  ip: "203.0.113.42",
});`;

const TS_WEBHOOK_VERIFY = `import { verifyWebhookSignature } from "@subdns/sdk";

export async function POST(req: Request) {
  const rawBody = await req.text();
  const signature = req.headers.get("x-subdns-signature-256") ?? "";

  const valid = await verifyWebhookSignature(
    rawBody,
    signature,
    process.env.SUBDNS_WEBHOOK_SECRET!,
  );

  if (!valid) {
    return new Response("Invalid signature", { status: 401 });
  }

  const event = JSON.parse(rawBody);
  console.log("Verified SubDNS event:", event.event, event.data);
  return new Response("ok", { status: 200 });
}`;

const PY_EXAMPLE = `import os
from subdns import SubDNS, RateLimitError, verify_webhook_signature

client = SubDNS(api_key=os.environ["SUBDNS_API_KEY"])

domains = client.domains.list()
root = domains.get("defaultDomain") or domains["domains"][0]

sub = client.subdomains.create(
    name="ml-gateway",
    domain=root,
    record_type="CNAME",
    target="gateway.example.net",
    proxied=False,
)

record = client.dns.create(
    subdomain_id=sub["id"],
    record_type="TXT",
    name="_acme-challenge",
    content="token-value-123",
    ttl=300,
)

print("Subdomain:", sub["id"], "Record:", record["id"])`;

const GO_EXAMPLE = `package main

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
		Name:   "go-api",
		Domain: domains.Domains[0],
		Type:   "CNAME",
		Target: "ingress.example.com",
	})
	if err != nil {
		panic(err)
	}

	fmt.Println("Created:", sub.ID)
}`;

const METHOD_REFERENCE = [
  { group: "Domains", method: "subdns.domains.list()", endpoint: "GET /api/domains" },
  { group: "Subdomains", method: "subdns.subdomains.list() / get(id)", endpoint: "GET /api/subdomains[/id]" },
  { group: "Subdomains", method: "subdns.subdomains.create(params)", endpoint: "POST /api/subdomains" },
  { group: "Subdomains", method: "subdns.subdomains.update(id, params)", endpoint: "PATCH /api/subdomains/[id]" },
  { group: "Subdomains", method: "subdns.subdomains.delete(id) / bulkDelete(ids)", endpoint: "DELETE /api/subdomains/[id]" },
  { group: "Subdomains", method: "subdns.subdomains.ownershipCertificate(id)", endpoint: "GET /api/subdomains/[id]/ownership-certificate" },
  { group: "DNS", method: "subdns.dns.create(params) / update(id, params)", endpoint: "POST /api/dns, PATCH /api/dns/[id]" },
  { group: "DNS", method: "subdns.dns.delete(id) / checkPropagation(id, domain)", endpoint: "DELETE /api/dns/[id], GET .../propagation" },
  { group: "API Keys", method: "subdns.apiKeys.list() / create() / delete()", endpoint: "GET/POST /api/api-keys" },
  { group: "Webhooks", method: "subdns.webhooks.list() / create() / test() / deliveries()", endpoint: "GET/POST /api/webhooks" },
  { group: "Uptime", method: "subdns.uptime.list() / create() / runCheck() / delete()", endpoint: "GET/POST /api/uptime" },
  { group: "Custom Domains", method: "subdns.customDomains.list() / add() / verify()", endpoint: "GET/POST /api/custom-domains" },
  { group: "DDNS", method: "subdns.ddns.update({ hostname, ip? })", endpoint: "GET /api/ddns/update" },
  { group: "Certificates", method: "subdns.certificates.list() / issue() / advance() / renew() / download()", endpoint: "GET/POST /api/certificates/acme" },
  { group: "User", method: "subdns.user.getPlan() / updateProfile() / getKyc()", endpoint: "GET/PATCH /api/user/*" },
];

export default function DocsSdkPage() {
  return (
    <article className="min-w-0 space-y-8">
      <header className="space-y-3 border-b border-border pb-6">
        <div className="inline-flex items-center gap-2 rounded-full border border-border bg-surface-subtle px-3 py-1 text-xs font-medium text-muted-foreground">
          Official Client Libraries
        </div>
        <h1 className="text-3xl font-medium tracking-tight text-foreground sm:text-4xl">
          SDKs &amp; Libraries
        </h1>
        <p className="max-w-2xl text-base leading-relaxed text-muted-foreground">
          Integrate SubDNS directly into Node.js, Edge workers, Python services, or Go backends.
          Every SDK ships with zero third-party runtime dependencies, automatic retries on rate limits,
          and typed REST error classes wired to <code className="rounded bg-surface-subtle px-1.5 py-0.5 text-xs">/api/*</code>.
        </p>
      </header>

      <section className="space-y-3">
        <h2 id="authentication" className="scroll-mt-24 text-xl font-medium text-foreground">
          Authentication &amp; API Keys
        </h2>
        <p className="text-sm leading-relaxed text-muted-foreground">
          Create a scoped API token prefixed with <code className="rounded bg-surface-subtle px-1.5 py-0.5 text-xs">subdns_</code> from{" "}
          <Link href="/dashboard/api-keys" className="font-medium text-foreground underline underline-offset-4">
            Dashboard → API Keys
          </Link>
          . Pass it via <code className="rounded bg-surface-subtle px-1.5 py-0.5 text-xs">SUBDNS_API_KEY</code> and never commit keys to source control.
        </p>
      </section>

      <section className="space-y-4">
        <h2 id="typescript-sdk" className="scroll-mt-24 text-xl font-medium text-foreground">
          TypeScript / JavaScript SDK (<code className="text-base">@subdns/sdk</code>)
        </h2>
        <p className="text-sm leading-relaxed text-muted-foreground">
          Works out of the box in Node.js 18+, Next.js Server Actions, Cloudflare Workers, Bun, and Deno using the standard Fetch API.
        </p>
        <CodeBlock code={TS_INSTALL} language="bash" filename="Install @subdns/sdk" />
        <CodeBlock code={TS_QUICKSTART} language="typescript" filename="quickstart.ts" />
        <h3 id="typescript-namespaces" className="scroll-mt-24 pt-2 text-base font-medium text-foreground">
          Resource Namespaces &amp; Full API Coverage
        </h3>
        <CodeBlock code={TS_NAMESPACES} language="typescript" filename="resources.ts" />
        <h3 id="webhook-verification" className="scroll-mt-24 pt-2 text-base font-medium text-foreground">
          Verifying Webhook Signatures
        </h3>
        <p className="text-sm leading-relaxed text-muted-foreground">
          SubDNS signs every webhook delivery with HMAC-SHA256 in the{" "}
          <code className="rounded bg-surface-subtle px-1.5 py-0.5 text-xs">X-SubDNS-Signature-256</code>{" "}
          header. Use <code className="rounded bg-surface-subtle px-1.5 py-0.5 text-xs">verifyWebhookSignature</code> to validate payloads safely in any runtime.
        </p>
        <CodeBlock code={TS_WEBHOOK_VERIFY} language="typescript" filename="webhook-handler.ts" />
      </section>

      <section className="space-y-4">
        <h2 id="python-sdk" className="scroll-mt-24 text-xl font-medium text-foreground">
          Python SDK (<code className="text-base">packages/sdk-python</code>)
        </h2>
        <p className="text-sm leading-relaxed text-muted-foreground">
          Lightweight Python 3.9+ library built solely on <code className="rounded bg-surface-subtle px-1.5 py-0.5 text-xs">urllib</code> and{" "}
          <code className="rounded bg-surface-subtle px-1.5 py-0.5 text-xs">hmac</code> with full type hints and automatic backoff retries.
        </p>
        <CodeBlock
          code={`pip install -e ./packages/sdk-python`}
          language="bash"
          filename="Install Python package locally"
        />
        <CodeBlock code={PY_EXAMPLE} language="python" filename="provision.py" />
      </section>

      <section className="space-y-4">
        <h2 id="go-sdk" className="scroll-mt-24 text-xl font-medium text-foreground">
          Go SDK (<code className="text-base">packages/sdk-go</code>)
        </h2>
        <p className="text-sm leading-relaxed text-muted-foreground">
          Idiomatic Go 1.21+ standard-library client with context propagation, functional client options, and typed{" "}
          <code className="rounded bg-surface-subtle px-1.5 py-0.5 text-xs">*subdns.APIError</code> helpers.
        </p>
        <CodeBlock code={GO_EXAMPLE} language="go" filename="main.go" />
      </section>

      <section className="space-y-3">
        <h2 id="method-reference" className="scroll-mt-24 text-xl font-medium text-foreground">
          Endpoint Mapping Reference
        </h2>
        <div className="overflow-x-auto rounded-2xl border border-border bg-card">
          <table className="w-full min-w-[540px] text-left text-sm">
            <thead className="border-b border-border bg-surface-subtle/60 text-xs uppercase tracking-wider text-muted-foreground">
              <tr>
                <th className="px-4 py-3 font-medium">Resource</th>
                <th className="px-4 py-3 font-medium">SDK Method</th>
                <th className="px-4 py-3 font-medium">REST Endpoint</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/70">
              {METHOD_REFERENCE.map((row) => (
                <tr key={row.method} className="hover:bg-surface-subtle/40">
                  <td className="px-4 py-2.5 font-medium text-foreground">{row.group}</td>
                  <td className="px-4 py-2.5 font-mono text-xs text-foreground">{row.method}</td>
                  <td className="px-4 py-2.5 font-mono text-xs text-muted-foreground">{row.endpoint}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="space-y-3">
        <h2 id="error-classes" className="scroll-mt-24 text-xl font-medium text-foreground">
          Error Classes &amp; Retries
        </h2>
        <p className="text-sm leading-relaxed text-muted-foreground">
          HTTP <code className="rounded bg-surface-subtle px-1.5 py-0.5 text-xs">429</code> and transient{" "}
          <code className="rounded bg-surface-subtle px-1.5 py-0.5 text-xs">502/503/504</code> responses are retried
          automatically (respecting <code className="rounded bg-surface-subtle px-1.5 py-0.5 text-xs">Retry-After</code>) up to{" "}
          <code className="rounded bg-surface-subtle px-1.5 py-0.5 text-xs">maxRetries</code> (default 2). Non-recoverable failures throw{" "}
          <code className="rounded bg-surface-subtle px-1.5 py-0.5 text-xs">AuthenticationError</code> (401),{" "}
          <code className="rounded bg-surface-subtle px-1.5 py-0.5 text-xs">ForbiddenError</code> (403),{" "}
          <code className="rounded bg-surface-subtle px-1.5 py-0.5 text-xs">NotFoundError</code> (404),{" "}
          <code className="rounded bg-surface-subtle px-1.5 py-0.5 text-xs">ConflictError</code> (409), or{" "}
          <code className="rounded bg-surface-subtle px-1.5 py-0.5 text-xs">ValidationError</code> (400).
        </p>
      </section>

      <DocsPager />
    </article>
  );
}
