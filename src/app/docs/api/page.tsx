import type { Metadata } from "next";
import Link from "next/link";
import { CodeBlock } from "@/components/docs/code-block";
import { getLivePlans } from "@/lib/plans-server";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "API Reference — SubDNS",
  description:
    "Complete API reference for the SubDNS REST API. Claim your corner, manage DNS records, and automate everything programmatically.",
};

interface EndpointDoc {
  id: string;
  method: "GET" | "POST" | "PATCH" | "DELETE";
  path: string;
  summary: string;
  description: string;
  curl: string;
  response: string;
}

const METHOD_BADGE: Record<EndpointDoc["method"], string> = {
  GET: "bg-[#3186ff]/12 text-[#3186ff]",
  POST: "bg-success-muted text-success",
  PATCH: "bg-warning-muted text-warning",
  DELETE: "bg-danger-muted text-danger",
};

const ENDPOINTS: EndpointDoc[] = [
  {
    id: "list-subdomains",
    method: "GET",
    path: "/api/subdomains",
    summary: "List your subdomains",
    description:
      "Returns all subdomains owned by the authenticated user along with DNS record counts and status.",
    curl: `curl https://subdns.m2hio.in/api/subdomains \\
  -H "Authorization: Bearer subdns_your_api_key"`,
    response: `{
  "subdomains": [
    {
      "id": "sub_01j8k2...",
      "name": "my-app",
      "domain": "m2hio.in",
      "full_domain": "my-app.m2hio.in",
      "status": "ACTIVE",
      "created_at": "2026-06-15T10:30:00.000Z"
    }
  ]
}`,
  },
  {
    id: "create-subdomain",
    method: "POST",
    path: "/api/subdomains",
    summary: "Claim a new subdomain",
    description:
      "Claims a new subdomain on m2hio.in subject to reserved-name checks, plan limits, and safety validation.",
    curl: `curl -X POST https://subdns.m2hio.in/api/subdomains \\
  -H "Authorization: Bearer subdns_your_api_key" \\
  -H "Content-Type: application/json" \\
  -d '{ "name": "api-staging" }'`,
    response: `{
  "subdomain": {
    "id": "sub_01j8k9...",
    "name": "api-staging",
    "domain": "m2hio.in",
    "full_domain": "api-staging.m2hio.in",
    "status": "ACTIVE"
  }
}`,
  },
  {
    id: "create-dns-record",
    method: "POST",
    path: "/api/dns",
    summary: "Create a DNS record",
    description:
      "Creates an A, AAAA, CNAME, MX, TXT, NS, SRV, or CAA record for a subdomain and syncs immediately to Cloudflare DNS.",
    curl: `curl -X POST https://subdns.m2hio.in/api/dns \\
  -H "Authorization: Bearer subdns_your_api_key" \\
  -H "Content-Type: application/json" \\
  -d '{
    "subdomainId": "sub_01j8k2...",
    "type": "A",
    "name": "@",
    "content": "192.0.2.42",
    "ttl": 1,
    "proxied": true
  }'`,
    response: `{
  "record": {
    "id": "dns_91x2m...",
    "type": "A",
    "name": "my-app.m2hio.in",
    "content": "192.0.2.42",
    "ttl": 1,
    "proxied": true,
    "status": "ACTIVE"
  }
}`,
  },
  {
    id: "update-dns-record",
    method: "PATCH",
    path: "/api/dns/[id]",
    summary: "Update a DNS record",
    description:
      "Updates the target content, TTL, priority, or Cloudflare proxy status of an existing DNS record.",
    curl: `curl -X PATCH https://subdns.m2hio.in/api/dns/dns_91x2m \\
  -H "Authorization: Bearer subdns_your_api_key" \\
  -H "Content-Type: application/json" \\
  -d '{
    "content": "198.51.100.14",
    "proxied": false,
    "ttl": 300
  }'`,
    response: `{
  "record": {
    "id": "dns_91x2m",
    "content": "198.51.100.14",
    "proxied": false,
    "ttl": 300
  }
}`,
  },
  {
    id: "delete-dns-record",
    method: "DELETE",
    path: "/api/dns/[id]",
    summary: "Delete a DNS record",
    description:
      "Removes a DNS record both from SubDNS and the upstream Cloudflare zone.",
    curl: `curl -X DELETE https://subdns.m2hio.in/api/dns/dns_91x2m \\
  -H "Authorization: Bearer subdns_your_api_key"`,
    response: `{
  "success": true
}`,
  },
  {
    id: "ddns-update",
    method: "GET",
    path: "/api/ddns/update",
    summary: "Update Dynamic DNS IP",
    description:
      "Updates your dynamic hostname with the caller's detected IP address or an explicit ?ip= parameter. Also compatible with /api/nic/update.",
    curl: `curl "https://subdns.m2hio.in/api/ddns/update?token=ddns_token_here&ip=203.0.113.25"`,
    response: `{
  "success": true,
  "hostname": "home.m2hio.in",
  "ip": "203.0.113.25"
}`,
  },
  {
    id: "webhooks",
    method: "POST",
    path: "/api/webhooks",
    summary: "Create & inspect webhooks",
    description:
      "Subscribe an HTTPS URL to subdomain, DNS, and uptime events. Inspect delivery attempts at /api/webhooks/[id]/deliveries.",
    curl: `curl -X POST https://subdns.m2hio.in/api/webhooks \\
  -H "Authorization: Bearer subdns_your_api_key" \\
  -H "Content-Type: application/json" \\
  -d '{
    "url": "https://example.com/hooks/subdns",
    "events": ["dns.created", "dns.updated", "subdomain.created"]
  }'`,
    response: `{
  "webhook": {
    "id": "wh_01k...",
    "url": "https://example.com/hooks/subdns",
    "events": ["dns.created", "dns.updated", "subdomain.created"],
    "is_active": true
  }
}`,
  },
  {
    id: "verify-domain",
    method: "GET",
    path: "/api/verify?domain=my-app.m2hio.in",
    summary: "Verify ownership certificate",
    description:
      "Public verification endpoint returning ownership certificate status and registration metadata for a SubDNS subdomain.",
    curl: `curl "https://subdns.m2hio.in/api/verify?domain=my-app.m2hio.in"`,
    response: `{
  "valid": true,
  "domain": "my-app.m2hio.in",
  "status": "ACTIVE"
}`,
  },
  {
    id: "acme-request",
    method: "POST",
    path: "/api/certificates/acme",
    summary: "Request ACME DNS-01 TLS certificate",
    description:
      "Starts an automated Let's Encrypt DNS-01 order (supports wildcards on Silver/Gold), provisions _acme-challenge TXT records via Cloudflare, and returns HTTP 202.",
    curl: `curl -X POST https://subdns.m2hio.in/api/certificates/acme \\
  -H "Authorization: Bearer subdns_your_api_key" \\
  -H "Content-Type: application/json" \\
  -d '{ "commonName": "*.my-app.m2hio.in" }'`,
    response: `{
  "certificate": {
    "id": "cert_01j8m...",
    "commonName": "*.my-app.m2hio.in",
    "status": "PENDING_CHALLENGE",
    "environment": "staging"
  }
}`,
  },
  {
    id: "acme-advance",
    method: "POST",
    path: "/api/certificates/acme/[id]",
    summary: "Finalize, retry, or renew ACME certificate",
    description:
      "Checks _acme-challenge TXT propagation and advances issuance, or triggers renewal/retry for an existing certificate order.",
    curl: `curl -X POST https://subdns.m2hio.in/api/certificates/acme/cert_01j8m... \\
  -H "Authorization: Bearer subdns_your_api_key" \\
  -H "Content-Type: application/json" \\
  -d '{ "action": "advance" }'`,
    response: `{
  "certificate": {
    "id": "cert_01j8m...",
    "status": "ISSUED",
    "expiresAt": "2026-09-13T10:30:00.000Z"
  },
  "propagated": true,
  "message": "Certificate issued successfully."
}`,
  },
];

const ERROR_CODES = [
  { code: "400", status: "Bad Request", desc: "Invalid payload, reserved subdomain name, or invalid DNS target." },
  { code: "401", status: "Unauthorized", desc: "Missing, expired, or malformed API key / session cookie." },
  { code: "403", status: "Forbidden", desc: "Account does not own the requested resource or plan limit reached." },
  { code: "404", status: "Not Found", desc: "Requested subdomain, DNS record, or webhook does not exist." },
  { code: "429", status: "Too Many Requests", desc: "API rate limit exceeded — retry with exponential backoff." },
  { code: "500", status: "Internal Error", desc: "Unexpected upstream DNS or server failure." },
];

export default async function ApiDocsPage() {
  const plans = await getLivePlans();
  return (
    <article className="space-y-12">
      <header className="space-y-4">
        <span className="inline-flex items-center rounded-full bg-[#bbe2ff]/55 px-3 py-1 font-mono text-xs font-medium text-[#1b4999]">
          REST API Reference
        </span>
        <h1 className="text-3xl font-medium tracking-[-0.03em] text-foreground sm:text-5xl">
          SubDNS REST API
        </h1>
        <p className="max-w-2xl text-base leading-relaxed text-muted-foreground sm:text-lg">
          Automate subdomains, DNS records, Dynamic DNS updates, API keys,
          webhooks, and uptime monitors over HTTPS JSON.
        </p>
      </header>

      <section aria-labelledby="authentication" className="space-y-3">
        <h2
          id="authentication"
          className="text-xl font-medium tracking-tight text-foreground sm:text-2xl"
        >
          Authentication &amp; Base URL
        </h2>
        <p className="text-sm leading-relaxed text-muted-foreground">
          All API requests go to{" "}
          <code className="rounded bg-secondary px-1.5 py-0.5 font-mono text-xs text-foreground">
            https://subdns.m2hio.in
          </code>{" "}
          with your API key passed as a Bearer token. Generate and manage keys
          in your{" "}
          <Link href="/developer/api-keys" className="text-[#3186ff] hover:underline">
            Developer Portal
          </Link>{" "}
          or test live requests inside the{" "}
          <Link href="/developer/playground" className="text-[#3186ff] hover:underline">
            API Playground
          </Link>
          .
        </p>
        <CodeBlock
          code={`Authorization: Bearer subdns_your_api_key\nContent-Type: application/json`}
          language="http"
          filename="Required Headers"
        />
      </section>

      <section aria-labelledby="plan-quotas" className="space-y-3">
        <h2
          id="plan-quotas"
          className="text-xl font-medium tracking-tight text-foreground sm:text-2xl"
        >
          Plan Resource Limits
        </h2>
        <div className="overflow-hidden rounded-2xl border border-border">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[480px] text-left text-sm">
              <thead className="border-b border-border bg-surface text-xs uppercase text-muted-foreground">
                <tr>
                  <th className="px-4 py-3 font-medium">Plan</th>
                  <th className="px-4 py-3 font-medium">Subdomains</th>
                  <th className="px-4 py-3 font-medium">DNS Records</th>
                  <th className="px-4 py-3 font-medium">API Keys</th>
                  <th className="px-4 py-3 font-medium">Log Retention</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/80">
                {plans.map((p) => (
                    <tr key={p.id} className="hover:bg-surface/60">
                      <td className="px-4 py-3 font-medium text-foreground">
                        {p.name} ({p.priceDisplay})
                      </td>
                      <td className="px-4 py-3 tabular-nums text-muted-foreground">
                        {p.maxSubdomains}
                      </td>
                      <td className="px-4 py-3 tabular-nums text-muted-foreground">
                        {p.maxDnsRecords}
                      </td>
                      <td className="px-4 py-3 tabular-nums text-muted-foreground">
                        {p.maxApiKeys}
                      </td>
                      <td className="px-4 py-3 tabular-nums text-muted-foreground">
                        {p.activityRetentionDays} days
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <section aria-labelledby="endpoints" className="space-y-8">
        <h2
          id="endpoints"
          className="text-xl font-medium tracking-tight text-foreground sm:text-2xl"
        >
          Endpoints
        </h2>

        {ENDPOINTS.map((ep) => (
          <div
            key={ep.id}
            className="agy-frosted-card rounded-2xl p-5 sm:p-6"
          >
            <div className="flex flex-wrap items-center gap-2.5">
              <span
                className={`rounded-full px-2.5 py-0.5 font-mono text-xs font-semibold ${METHOD_BADGE[ep.method]}`}
              >
                {ep.method}
              </span>
              <code className="break-all font-mono text-sm font-medium text-foreground">
                {ep.path}
              </code>
            </div>

            <h3
              id={ep.id}
              className="mt-3 text-lg font-medium tracking-tight text-foreground"
            >
              {ep.summary}
            </h3>
            <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
              {ep.description}
            </p>

            <CodeBlock code={ep.curl} language="bash" filename="Example Request" />
            <CodeBlock code={ep.response} language="json" filename="200 OK Response" />
          </div>
        ))}
      </section>

      <section aria-labelledby="error-codes" className="space-y-3">
        <h2
          id="error-codes"
          className="text-xl font-medium tracking-tight text-foreground sm:text-2xl"
        >
          HTTP Status Codes
        </h2>
        <div className="overflow-hidden rounded-2xl border border-border">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[460px] text-left text-sm">
              <thead className="border-b border-border bg-surface text-xs uppercase text-muted-foreground">
                <tr>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium">Name</th>
                  <th className="px-4 py-3 font-medium">Meaning</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/80">
                {ERROR_CODES.map((err) => (
                  <tr key={err.code} className="hover:bg-surface/60">
                    <td className="px-4 py-3 font-mono text-xs font-semibold text-foreground">
                      {err.code}
                    </td>
                    <td className="px-4 py-3 font-medium text-foreground">
                      {err.status}
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">
                      {err.desc}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </article>
  );
}
