import Link from "next/link";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

const apiDocSections = [
  {
    title: "Authentication",
    content:
      "All API requests require an API key passed via the `Authorization` header:\n\n```\nAuthorization: Bearer sdns_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx\n```\n\nKeys are managed from the API Keys section. Each key can be scoped to specific resources (subdomains, DNS, webhooks) with read or write access.",
  },
  {
    title: "Base URL",
    content: "```\nhttps://subdns.m2hio.in\n```",
  },
  {
    title: "Rate Limiting",
    content:
      "API requests are rate-limited to 60 requests per minute per key. Exceeding this returns a `429 Too Many Requests` response with a `Retry-After` header.",
  },
  {
    title: "Error Codes",
    content:
      "| Code | Description |\n|------|-------------|\n| 400 | Bad Request — malformed payload |\n| 401 | Unauthorized — invalid or missing API key |\n| 403 | Forbidden — key lacks required scope |\n| 404 | Not Found |\n| 429 | Rate limit exceeded |\n| 500 | Internal server error |",
  },
];

export default function DeveloperApiDocs() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-medium tracking-tight">API Documentation</h1>
        <p className="mt-1 text-sm text-muted-foreground">Reference for the SubDNS REST API.</p>
      </div>

      {apiDocSections.map((section) => (
        <Card key={section.title}>
          <CardHeader>
            <CardTitle>{section.title}</CardTitle>
          </CardHeader>
          <CardContent>
            <pre className="overflow-x-auto whitespace-pre-wrap rounded-xl bg-surface-subtle p-4 font-mono text-xs leading-relaxed text-muted-foreground sm:text-sm">
              {section.content}
            </pre>
          </CardContent>
        </Card>
      ))}

      <p className="text-xs text-muted-foreground">
        For the full API specification and interactive endpoints, visit the{" "}
        <Link href="/docs/api" className="text-accent underline underline-offset-4">
          complete API reference
        </Link>
        .
      </p>
    </div>
  );
}
