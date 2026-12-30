import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

const cliCommands = [
  { cmd: "subdns login", desc: "Authenticate with your API key" },
  { cmd: "subdns subdomains list", desc: "List all your subdomains" },
  { cmd: "subdns subdomains create <name>", desc: "Create a new subdomain" },
  { cmd: "subdns dns list <subdomain>", desc: "List DNS records for a subdomain" },
  { cmd: "subdns dns add <subdomain> --type A --value 1.2.3.4", desc: "Add a DNS record" },
  { cmd: "subdns webhooks list", desc: "List webhook endpoints" },
  { cmd: "subdns webhooks test <id>", desc: "Test a webhook endpoint" },
  { cmd: "subdns logs", desc: "View recent activity logs" },
];

export default function DeveloperCli() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-medium tracking-tight">CLI Reference</h1>
        <p className="mt-1 text-sm text-muted-foreground">Command-line tool for SubDNS.</p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Installation</CardTitle>
        </CardHeader>
        <CardContent>
          <pre className="overflow-x-auto rounded-xl bg-surface-subtle p-4 font-mono text-sm">
            npm install -g @subdns/cli
          </pre>
          <p className="mt-2 text-xs text-muted-foreground">Requires Node.js 18+.</p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Authentication</CardTitle>
        </CardHeader>
        <CardContent>
          <pre className="overflow-x-auto rounded-xl bg-surface-subtle p-4 font-mono text-sm">subdns login</pre>
          <p className="mt-2 text-xs text-muted-foreground">
            You will be prompted to enter your API key. The key is stored securely in your system keychain.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Commands</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="space-y-3">
            {cliCommands.map((c) => (
              <div key={c.cmd} className="flex flex-col gap-1 sm:flex-row sm:items-center sm:gap-4">
                <code className="shrink-0 rounded-lg bg-surface-subtle px-2.5 py-1 font-mono text-xs">
                  {c.cmd}
                </code>
                <span className="text-xs text-muted-foreground">{c.desc}</span>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
