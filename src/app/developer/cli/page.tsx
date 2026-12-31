"use client";

import Link from "next/link";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { CodeBlock } from "@/components/docs/code-block";
import { ArrowRight, Key, Terminal, Zap } from "lucide-react";

const SETUP_SCRIPT = `npm install -g @subdns/cli
subdns login --key subdns_your_api_key
subdns whoami`;

const WORKFLOW_SCRIPT = `# Provision a staging subdomain in one command
subdns create staging-app --type CNAME --target edge.vercel-dns.com

# Attach verification TXT and custom MX records
subdns dns add staging-app --type TXT --name _verify --value "subdns-ready"
subdns dns add staging-app --type MX --name @ --content mail.example.com --priority 10

# Inspect records as JSON for CI/CD scripts
subdns ls --json
subdns dns list staging-app --json

# Run a live webhook test ping & view logs
subdns webhooks ls
subdns logs --limit 10`;

const CI_ENV_SCRIPT = `export SUBDNS_API_KEY="\${{ secrets.SUBDNS_API_KEY }}"
subdns create "pr-\${GITHUB_RUN_NUMBER}" --type CNAME --target preview.example.com --json`;

export default function DeveloperCliPage() {
  return (
    <div className="min-w-0 space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="mb-2 flex items-center gap-2">
            <Badge variant="outline" className="font-mono text-xs">@subdns/cli v0.3.0</Badge>
          </div>
          <h1 className="text-2xl font-medium tracking-tight text-foreground">CLI Reference</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Manage subdomains, DNS records, propagation checks, and webhooks directly from your shell or CI runner.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link href="/dashboard/api-keys" className={buttonVariants({ variant: "secondary", size: "sm" })}>
            <Key className="h-3.5 w-3.5" /> API Keys
          </Link>
          <Link href="/docs/cli" className={buttonVariants({ variant: "primary", size: "sm" })}>
            Full CLI Docs <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Terminal className="h-4 w-4 text-[#3186ff]" /> Quick Setup
            </CardTitle>
            <CardDescription>Install globally and authenticate with a <code className="rounded bg-surface-subtle px-1 py-0.5 text-xs">subdns_</code> key.</CardDescription>
          </CardHeader>
          <CardContent>
            <CodeBlock code={SETUP_SCRIPT} language="bash" filename="Terminal" />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Zap className="h-4 w-4 text-emerald-600" /> CI/CD Ephemeral Previews
            </CardTitle>
            <CardDescription>Use <code className="rounded bg-surface-subtle px-1 py-0.5 text-xs">SUBDNS_API_KEY</code> and <code className="rounded bg-surface-subtle px-1 py-0.5 text-xs">--json</code> in GitHub Actions.</CardDescription>
          </CardHeader>
          <CardContent>
            <CodeBlock code={CI_ENV_SCRIPT} language="bash" filename=".github/workflows/preview.yml" />
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Common Workflows</CardTitle>
          <CardDescription>Subdomain commands resolve either UUIDs or names like <code className="rounded bg-surface-subtle px-1 py-0.5 text-xs">staging-app</code>.</CardDescription>
        </CardHeader>
        <CardContent>
          <CodeBlock code={WORKFLOW_SCRIPT} language="bash" filename="cli-workflows.sh" />
        </CardContent>
      </Card>
    </div>
  );
}
