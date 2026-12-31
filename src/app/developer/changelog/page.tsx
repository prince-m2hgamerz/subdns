import Link from "next/link";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

interface Release {
  version: string;
  date: string;
  tag: "stable" | "beta" | "deprecated";
  changes: { type: "feature" | "fix" | "breaking" | "improvement"; text: string }[];
}

const releases: Release[] = [
  {
    version: "v2.6.0",
    date: "December 2026",
    tag: "stable",
    changes: [
      { type: "feature", text: "@subdns/sdk v1.2.0 resource namespaces, exponential retries, and verifyWebhookSignature()" },
      { type: "feature", text: "Official Python (packages/sdk-python) and Go (packages/sdk-go) zero-dependency SDKs" },
      { type: "feature", text: "SubDNS CLI v0.3.0 adds whoami, domains, create/update, dns list/update/propagation, and webhooks list/test" },
      { type: "feature", text: "Expanded webhook & email triggers: user.login, api_key.deleted, subscription.due, account.unbanned, and dns.record.*" },
      { type: "fix", text: "Fixed SDK /api endpoint resolution, CLI --value flag alias, and admin self-plan PATCH handling" },
    ],
  },
  {
    version: "v2.5.0",
    date: "November 2026",
    tag: "stable",
    changes: [
      { type: "feature", text: "Admin Email System supporting individual outreach and segmented bulk announcements" },
      { type: "improvement", text: "Editorial 16:9 blog covers, mobile TOC drawer, and search/tag filtering across /blog" },
      { type: "improvement", text: "Unified Antigravity light-first design tokens and transparent sticky navigation" },
    ],
  },
  {
    version: "v2.1.0",
    date: "June 15, 2026",
    tag: "stable",
    changes: [
      { type: "feature", text: "New DNS-over-HTTPS (DoH) endpoint: POST /api/v1/dns/resolve" },
      { type: "feature", text: "Bulk subdomain operations: create, update, and delete in batches" },
      { type: "improvement", text: "Reduced API latency by 35% with optimized DNS propagation checks" },
      { type: "fix", text: "Webhook HMAC signature now uses SHA-256 consistently" },
    ],
  },
  {
    version: "v2.0.0",
    date: "May 1, 2026",
    tag: "stable",
    changes: [
      { type: "breaking", text: "API version bumped to v1. All /api/v0 endpoints are deprecated" },
      { type: "feature", text: "Subdomain health monitoring with configurable check intervals" },
      { type: "feature", text: "Granular API key scopes (read / write per resource type)" },
      { type: "feature", text: "Custom DNS record types: MX, CAA, SRV, and TLSA" },
      { type: "improvement", text: "Rate limit headers now include remaining and reset timestamps" },
    ],
  },
  {
    version: "v1.12.0",
    date: "March 10, 2026",
    tag: "stable",
    changes: [
      { type: "feature", text: "Webhook event delivery with retry and dead-letter queue" },
      { type: "improvement", text: "Error responses now include request IDs for debugging" },
      { type: "fix", text: "Fixed pagination cursor encoding for large result sets" },
    ],
  },
  {
    version: "v1.11.0",
    date: "January 22, 2026",
    tag: "stable",
    changes: [
      { type: "feature", text: "Activity log API: GET /api/v1/activity with event filtering" },
      { type: "feature", text: "Subdomain ownership verification via TXT record" },
      { type: "improvement", text: "SDK auto-retry with exponential backoff for 429 responses" },
    ],
  },
  {
    version: "v1.10.0-beta",
    date: "December 5, 2025",
    tag: "beta",
    changes: [
      { type: "feature", text: "Edge functions runtime preview (limited beta)" },
      { type: "feature", text: "Custom SSL certificate upload for subdomains" },
    ],
  },
  {
    version: "v1.9.0",
    date: "October 18, 2025",
    tag: "stable",
    changes: [
      { type: "feature", text: "API playground — interactive endpoint tester" },
      { type: "fix", text: "DNS propagation timeout increased from 30s to 60s for slow TLDs" },
      { type: "improvement", text: "OpenAPI spec now available at /api/v1/openapi.json" },
    ],
  },
];

const tagVariants: Record<Release["tag"], "success" | "warning" | "destructive"> = {
  stable: "success",
  beta: "warning",
  deprecated: "destructive",
};

const changeStyles: Record<string, string> = {
  feature: "text-info",
  fix: "text-success",
  breaking: "text-danger",
  improvement: "text-muted-foreground",
};

export default function ChangelogPage() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-medium tracking-tight">Changelog</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Track API changes, new features, fixes, and platform improvements.
        </p>
      </div>

      <div className="space-y-4">
        {releases.map((release) => (
          <Card key={release.version}>
            <CardHeader className="pb-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <CardTitle className="font-mono text-base">{release.version}</CardTitle>
                  <Badge variant={tagVariants[release.tag]}>{release.tag}</Badge>
                </div>
                <CardDescription>{release.date}</CardDescription>
              </div>
            </CardHeader>
            <CardContent>
              <ul className="space-y-1.5">
                {release.changes.map((change, i) => (
                  <li key={i} className="flex items-start gap-2 text-sm">
                    <span className={`mt-0.5 shrink-0 font-medium ${changeStyles[change.type]}`}>
                      {change.type === "feature" && "+"}
                      {change.type === "fix" && "✓"}
                      {change.type === "breaking" && "⚠"}
                      {change.type === "improvement" && "→"}
                    </span>
                    <span className={change.type === "breaking" ? "text-danger" : "text-muted-foreground"}>
                      {change.text}
                    </span>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        ))}
      </div>

      <p className="text-center text-xs text-muted-foreground">
        Follow full platform updates on the{" "}
        <Link href="/changelog" className="text-accent underline underline-offset-4">
          public changelog
        </Link>
        .
      </p>
    </div>
  );
}
