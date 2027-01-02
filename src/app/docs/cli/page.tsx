import type { Metadata } from "next";
import Link from "next/link";
import { CodeBlock } from "@/components/docs/code-block";
import { DocsPager } from "@/components/docs/pager";

export const metadata: Metadata = {
  title: "CLI Reference — SubDNS Docs",
  description:
    "Install and use @subdns/cli v0.3.0 to claim subdomains, manage DNS records, test webhooks, and stream audit logs from any terminal or CI pipeline.",
};

const INSTALL_CODE = `npm install -g @subdns/cli
subdns --version`;

const AUTH_CODE = `# Interactive API key prompt
subdns login

# Non-interactive login (e.g. CI/CD)
subdns login --key subdns_your_api_key_here

# Or authenticate directly with environment variables
export SUBDNS_API_KEY="subdns_your_api_key_here"
export SUBDNS_API_URL="https://subdns.m2hio.in"

# Verify your active session, plan, and default root domain
subdns whoami`;

const SUBDOMAIN_CODE = `# Inspect active root domains
subdns domains

# Claim a subdomain pointing to Vercel or your origin server
subdns create my-app --type CNAME --target cname.vercel-dns.com
subdns claim api-edge --type A --target 203.0.113.10 --proxied

# Delegate control to custom nameservers
subdns create custom-ns --delegated --ns ns1.example.net,ns2.example.net

# List subdomains (table or JSON for scripts)
subdns ls
subdns ls --json

# Inspect details & child DNS records (accepts UUID or FQDN/name)
subdns info my-app
subdns update my-app --proxied
subdns release my-app --yes`;

const DNS_CODE = `# List DNS records on a subdomain
subdns dns list my-app

# Add A, AAAA, CNAME, TXT, MX, NS, SRV, or CAA records (--content or --value)
subdns dns add my-app --type TXT --name _verify --content "subdns=ok" --ttl 300
subdns dns add my-app --type MX --name @ --value mail.example.com --priority 10

# Update or delete an existing DNS record
subdns dns update <recordId> --value "updated-token" --ttl 600
subdns dns rm <recordId> --yes

# Check global DNS propagation across resolvers
subdns dns propagation <recordId> --domain my-app.m2hio.in`;

const WEBHOOKS_LOGS_CODE = `# Inspect and trigger webhooks
subdns webhooks ls
subdns webhooks test <webhookId>

# Automate ACME DNS-01 TLS certificates (Silver & Gold)
subdns certs ls
subdns certs issue "*.my-app.m2hio.in"
subdns certs status <certId> --verify
subdns certs renew <certId>

# Stream recent account audit logs
subdns logs --limit 25 --json`;

const COMMAND_TABLE = [
  { cmd: "subdns login [--key] [--url]", desc: "Save API key (`subdns_...`) & verify session" },
  { cmd: "subdns logout", desc: "Clear stored local CLI credentials" },
  { cmd: "subdns whoami [--json]", desc: "Show plan, default domain, and subdomain count" },
  { cmd: "subdns status [--json]", desc: "Check auth status and live platform health" },
  { cmd: "subdns config [--set-url] [--set-domain]", desc: "Read or update persisted CLI config" },
  { cmd: "subdns domains [--json]", desc: "List available active root domains" },
  { cmd: "subdns create / claim <name>", desc: "Claim a new subdomain (`--target`, `--type`, `--proxied`)" },
  { cmd: "subdns list / ls [--json]", desc: "List all subdomains on your account" },
  { cmd: "subdns info <idOrName> [--json]", desc: "Show subdomain details and DNS records" },
  { cmd: "subdns update <idOrName>", desc: "Update target, record type, proxy, or nameservers" },
  { cmd: "subdns release <idOrName> [--yes]", desc: "Delete subdomain and its attached DNS records" },
  { cmd: "subdns dns list <subIdOrName>", desc: "List DNS records attached to a subdomain" },
  { cmd: "subdns dns add <subIdOrName>", desc: "Add DNS record (`--type`, `--name`, `--content`/`--value`)" },
  { cmd: "subdns dns update <recordId>", desc: "Update content, TTL, priority, or proxy mode" },
  { cmd: "subdns dns rm <recordId> [--yes]", desc: "Delete a DNS record by ID" },
  { cmd: "subdns dns propagation <id> --domain", desc: "Check global DNS propagation status" },
  { cmd: "subdns webhooks list / test <id>", desc: "Inspect webhooks and send `test.ping` events" },
  { cmd: "subdns certs list / issue <domain>", desc: "List or request automated ACME DNS-01 TLS certificates" },
  { cmd: "subdns certs status / renew <certId>", desc: "Verify DNS-01 propagation, finalize, or renew certificates" },
  { cmd: "subdns logs [--limit] [--page] [--json]", desc: "Print account audit activity trail" },
];

export default function DocsCliPage() {
  return (
    <article className="min-w-0 space-y-8">
      <header className="space-y-3 border-b border-border pb-6">
        <div className="inline-flex items-center gap-2 rounded-full border border-border bg-surface-subtle px-3 py-1 text-xs font-medium text-muted-foreground">
          @subdns/cli v0.3.0
        </div>
        <h1 className="text-3xl font-medium tracking-tight text-foreground sm:text-4xl">
          SubDNS CLI
        </h1>
        <p className="max-w-2xl text-base leading-relaxed text-muted-foreground">
          Manage subdomains, DNS records, delegated nameservers, webhooks, and audit logs from your terminal or CI/CD workflows.
        </p>
      </header>

      <section className="space-y-3">
        <h2 id="installation" className="scroll-mt-24 text-xl font-medium text-foreground">
          Installation
        </h2>
        <p className="text-sm leading-relaxed text-muted-foreground">
          Requires Node.js 18 or newer. Install globally with npm or run straight from the workspace{" "}
          <code className="rounded bg-surface-subtle px-1.5 py-0.5 text-xs">cli/</code> package.
        </p>
        <CodeBlock code={INSTALL_CODE} language="bash" filename="Install CLI" />
      </section>

      <section className="space-y-3">
        <h2 id="authentication" className="scroll-mt-24 text-xl font-medium text-foreground">
          Authentication &amp; Environment Variables
        </h2>
        <p className="text-sm leading-relaxed text-muted-foreground">
          Generate a <code className="rounded bg-surface-subtle px-1.5 py-0.5 text-xs">subdns_...</code> API key in{" "}
          <Link href="/dashboard/api-keys" className="font-medium text-foreground underline underline-offset-4">
            Dashboard → API Keys
          </Link>
          . Use <code className="rounded bg-surface-subtle px-1.5 py-0.5 text-xs">SUBDNS_API_KEY</code> and{" "}
          <code className="rounded bg-surface-subtle px-1.5 py-0.5 text-xs">SUBDNS_API_URL</code> in automated pipelines without writing credentials to disk.
        </p>
        <CodeBlock code={AUTH_CODE} language="bash" filename="Authenticate session" />
      </section>

      <section className="space-y-3">
        <h2 id="subdomains" className="scroll-mt-24 text-xl font-medium text-foreground">
          Managing Subdomains
        </h2>
        <p className="text-sm leading-relaxed text-muted-foreground">
          Subdomain commands resolve both UUIDs and subdomain names (e.g. <code className="rounded bg-surface-subtle px-1.5 py-0.5 text-xs">my-app</code> or{" "}
          <code className="rounded bg-surface-subtle px-1.5 py-0.5 text-xs">my-app.m2hio.in</code>), and support{" "}
          <code className="rounded bg-surface-subtle px-1.5 py-0.5 text-xs">--json</code> for shell scripting with <code className="rounded bg-surface-subtle px-1.5 py-0.5 text-xs">jq</code>.
        </p>
        <CodeBlock code={SUBDOMAIN_CODE} language="bash" filename="Subdomain workflows" />
      </section>

      <section className="space-y-3">
        <h2 id="dns-records" className="scroll-mt-24 text-xl font-medium text-foreground">
          DNS Records &amp; Propagation
        </h2>
        <CodeBlock code={DNS_CODE} language="bash" filename="DNS commands" />
      </section>

      <section className="space-y-3">
        <h2 id="webhooks-logs" className="scroll-mt-24 text-xl font-medium text-foreground">
          Webhooks &amp; Audit Logs
        </h2>
        <CodeBlock code={WEBHOOKS_LOGS_CODE} language="bash" filename="Webhooks & logs" />
      </section>

      <section className="space-y-3">
        <h2 id="command-reference" className="scroll-mt-24 text-xl font-medium text-foreground">
          Complete Command Reference
        </h2>
        <div className="overflow-x-auto rounded-2xl border border-border bg-card">
          <table className="w-full min-w-[540px] text-left text-sm">
            <thead className="border-b border-border bg-surface-subtle/60 text-xs uppercase tracking-wider text-muted-foreground">
              <tr>
                <th className="px-4 py-3 font-medium">Command</th>
                <th className="px-4 py-3 font-medium">Description</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/70">
              {COMMAND_TABLE.map((row) => (
                <tr key={row.cmd} className="hover:bg-surface-subtle/40">
                  <td className="px-4 py-2.5 font-mono text-xs text-foreground">{row.cmd}</td>
                  <td className="px-4 py-2.5 text-muted-foreground">{row.desc}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <DocsPager />
    </article>
  );
}
