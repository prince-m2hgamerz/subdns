"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { Copy, Check, Globe } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { EmptyState, LoadingState } from "@/components/ui/state";

interface Subdomain {
  id: string;
  name: string;
  domain: string;
  fullDomain: string;
  target: string;
  type: string;
}

interface ApiKey {
  id: string;
  name: string;
  key: string;
}

export default function DdnsPage() {
  const [subdomains, setSubdomains] = useState<Subdomain[]>([]);
  const [keys, setKeys] = useState<ApiKey[]>([]);
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    Promise.all([fetch("/api/subdomains"), fetch("/api/api-keys")])
      .then(async ([subRes, keyRes]) => {
        if (!active) return;
        if (subRes.ok) {
          const data = await subRes.json();
          if (active) setSubdomains(data.subdomains || []);
        }
        if (keyRes.ok) {
          const data = await keyRes.json();
          if (active) setKeys(data.keys || []);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const copyToClipboard = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopied(id);
    setTimeout(() => setCopied(null), 2000);
  };

  const aRecords = subdomains.filter((s) => s.type === "A" || s.type === "AAAA");

  if (loading) {
    return <LoadingState label="Loading Dynamic DNS..." rows={4} />;
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-medium tracking-tight text-foreground">Dynamic DNS</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Auto-update A / AAAA records from your devices
        </p>
      </div>

      {keys.length === 0 && (
        <Card className="border-warning/40 bg-warning-muted/40">
          <CardContent className="py-4">
            <p className="text-sm text-warning">
              You need at least one API key to use DDNS.{" "}
              <Link href="/dashboard/api-keys" className="font-medium underline underline-offset-2">
                Create one here
              </Link>
              .
            </p>
          </CardContent>
        </Card>
      )}

      {aRecords.length === 0 ? (
        <EmptyState
          icon={Globe}
          title="No A or AAAA records found"
          description="Create a subdomain with an A or AAAA record first to configure Dynamic DNS."
          action={
            <Link href="/dashboard/subdomains/new">
              <Button variant="primary" size="sm">Create Subdomain</Button>
            </Link>
          }
        />
      ) : (
        <div className="space-y-4">
          {aRecords.map((sub) => (
            <Card key={sub.id}>
              <CardHeader>
                <div className="flex items-center justify-between">
                  <div>
                    <CardTitle className="font-mono text-base">{sub.fullDomain}</CardTitle>
                    <CardDescription>
                      {sub.type} → {sub.target}
                    </CardDescription>
                  </div>
                  <Globe className="h-4 w-4 text-muted-foreground" />
                </div>
              </CardHeader>
              <CardContent>
                <Tabs defaultValue="curl">
                  <TabsList>
                    <TabsTrigger value="curl">cURL</TabsTrigger>
                    <TabsTrigger value="ddclient">ddclient</TabsTrigger>
                    <TabsTrigger value="inadyn">inadyn</TabsTrigger>
                  </TabsList>

                  <TabsContent value="curl" className="mt-3">
                    {keys.length > 0 && (
                      <div className="space-y-2.5">
                        <p className="text-xs text-muted-foreground">
                          Replace <code className="rounded bg-surface-subtle px-1 py-0.5 font-mono">YOUR_API_KEY</code> with your key.
                        </p>
                        <pre className="overflow-x-auto rounded-xl border border-border bg-surface p-3.5 font-mono text-xs text-foreground">
                          {`curl -s "https://subdns.m2hio.in/api/ddns/update?hostname=${sub.fullDomain}&myip=AUTO" \\
  -H "Authorization: Bearer ${keys[0].key}"`}
                        </pre>
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() =>
                            copyToClipboard(
                              `curl -s "https://subdns.m2hio.in/api/ddns/update?hostname=${sub.fullDomain}&myip=AUTO" -H "Authorization: Bearer ${keys[0].key}"`,
                              `curl-${sub.id}`,
                            )
                          }
                        >
                          {copied === `curl-${sub.id}` ? (
                            <Check className="h-3.5 w-3.5 text-success" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                          Copy
                        </Button>
                      </div>
                    )}
                  </TabsContent>

                  <TabsContent value="ddclient" className="mt-3">
                    {keys.length > 0 && (
                      <div className="space-y-2.5">
                        <p className="text-xs text-muted-foreground">
                          Add to <code className="rounded bg-surface-subtle px-1 py-0.5 font-mono">/etc/ddclient/ddclient.conf</code>:
                        </p>
                        <pre className="overflow-x-auto rounded-xl border border-border bg-surface p-3.5 font-mono text-xs text-foreground">
{`daemon=300
ssl=yes
protocol=dyndns2
use=web, web=checkip.amazonaws.com/
server=subdns.m2hio.in
login=${keys[0].key}
password=${keys[0].key}
${sub.fullDomain}`}
                        </pre>
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() =>
                            copyToClipboard(
                              `daemon=300\nssl=yes\nprotocol=dyndns2\nuse=web, web=checkip.amazonaws.com/\nserver=subdns.m2hio.in\nlogin=${keys[0].key}\npassword=${keys[0].key}\n${sub.fullDomain}`,
                              `ddclient-${sub.id}`,
                            )
                          }
                        >
                          {copied === `ddclient-${sub.id}` ? (
                            <Check className="h-3.5 w-3.5 text-success" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                          Copy
                        </Button>
                      </div>
                    )}
                  </TabsContent>

                  <TabsContent value="inadyn" className="mt-3">
                    {keys.length > 0 && (
                      <div className="space-y-2.5">
                        <p className="text-xs text-muted-foreground">
                          Add to <code className="rounded bg-surface-subtle px-1 py-0.5 font-mono">/etc/inadyn.conf</code>:
                        </p>
                        <pre className="overflow-x-auto rounded-xl border border-border bg-surface p-3.5 font-mono text-xs text-foreground">
{`period = 300
provider default {
  ssl = true
  protocol = dyndns2
  ddns-server = subdns.m2hio.in
  ddns-path = /api/ddns/update
  username = ${keys[0].key}
  password = ${keys[0].key}
  hostname = ${sub.fullDomain}
}`}
                        </pre>
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() =>
                            copyToClipboard(
                              `period = 300\nprovider default {\n  ssl = true\n  protocol = dyndns2\n  ddns-server = subdns.m2hio.in\n  ddns-path = /api/ddns/update\n  username = ${keys[0].key}\n  password = ${keys[0].key}\n  hostname = ${sub.fullDomain}\n}`,
                              `inadyn-${sub.id}`,
                            )
                          }
                        >
                          {copied === `inadyn-${sub.id}` ? (
                            <Check className="h-3.5 w-3.5 text-success" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                          Copy
                        </Button>
                      </div>
                    )}
                  </TabsContent>
                </Tabs>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">REST API</CardTitle>
          <CardDescription>JSON endpoint for programmatic updates</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div>
            <p className="mb-1.5 font-mono text-xs text-muted-foreground">POST /api/ddns/update</p>
            <pre className="overflow-x-auto rounded-xl border border-border bg-surface p-3.5 font-mono text-xs text-foreground">
{`curl -X POST "https://subdns.m2hio.in/api/ddns/update" \\
  -H "Authorization: Bearer YOUR_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"hostname": "myhost.example.com", "myip": "1.2.3.4", "type": "A"}'`}
            </pre>
          </div>

          <div className="overflow-x-auto rounded-xl border border-border">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-border bg-surface">
                  <th className="px-4 py-2.5 text-left font-medium text-foreground">Code</th>
                  <th className="px-4 py-2.5 text-left font-medium text-foreground">Meaning</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border text-muted-foreground">
                <tr><td className="px-4 py-2 font-mono text-foreground">good &lt;ip&gt;</td><td className="px-4 py-2">Record updated</td></tr>
                <tr><td className="px-4 py-2 font-mono text-foreground">nochg &lt;ip&gt;</td><td className="px-4 py-2">No change needed</td></tr>
                <tr><td className="px-4 py-2 font-mono text-foreground">badauth</td><td className="px-4 py-2">Invalid API key</td></tr>
                <tr><td className="px-4 py-2 font-mono text-foreground">nohost</td><td className="px-4 py-2">Hostname not found</td></tr>
                <tr><td className="px-4 py-2 font-mono text-foreground">notfqdn</td><td className="px-4 py-2">Invalid hostname</td></tr>
              </tbody>
            </table>
          </div>

          <Button
            variant="secondary"
            size="sm"
            onClick={() => copyToClipboard("https://subdns.m2hio.in/api/ddns/update", "endpoint")}
          >
            {copied === "endpoint" ? (
              <Check className="h-3.5 w-3.5 text-success" />
            ) : (
              <Copy className="h-3.5 w-3.5" />
            )}
            Copy Endpoint URL
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
