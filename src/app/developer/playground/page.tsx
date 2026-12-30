"use client";

import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Play, Loader2, Copy, Check } from "lucide-react";

type HttpMethod = "GET" | "POST" | "PUT" | "DELETE" | "PATCH";

const methods: HttpMethod[] = ["GET", "POST", "PUT", "DELETE", "PATCH"];

const methodColors: Record<HttpMethod, string> = {
  GET: "text-success border-success/40",
  POST: "text-info border-info/40",
  PUT: "text-warning border-warning/40",
  DELETE: "text-danger border-danger/40",
  PATCH: "text-accent border-accent/40",
};

const exampleEndpoints = [
  { method: "GET" as HttpMethod, path: "/api/subdomains", desc: "List all subdomains" },
  { method: "POST" as HttpMethod, path: "/api/subdomains", desc: "Create a new subdomain" },
  { method: "GET" as HttpMethod, path: "/api/dns", desc: "List DNS records" },
  { method: "GET" as HttpMethod, path: "/api/webhooks", desc: "List webhooks" },
  { method: "GET" as HttpMethod, path: "/api/uptime", desc: "List uptime monitors" },
];

export default function PlaygroundPage() {
  const [method, setMethod] = useState<HttpMethod>("GET");
  const [path, setPath] = useState("/api/subdomains");
  const [response, setResponse] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);

  const handleSend = async () => {
    setLoading(true);
    setError("");
    setResponse(null);
    try {
      const res = await fetch(path, { method });
      const text = await res.text();
      let formatted = text;
      try {
        formatted = JSON.stringify(JSON.parse(text), null, 2);
      } catch {}
      setResponse(`HTTP ${res.status} ${res.statusText}\n\n${formatted}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Request failed");
    } finally {
      setLoading(false);
    }
  };

  const fullUrl = `https://subdns.m2hio.in${path}`;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-medium tracking-tight">Playground</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Test API endpoints live. Authenticated with your current session.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Request</CardTitle>
          <CardDescription>Select a method and enter an endpoint path</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {methods.map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMethod(m)}
                className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                  method === m
                    ? `${methodColors[m]} bg-surface-subtle`
                    : "border-border text-muted-foreground hover:border-border-strong"
                }`}
              >
                {m}
              </button>
            ))}
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Input
              value={path}
              onChange={(e) => setPath(e.target.value)}
              placeholder="/api/v1/..."
              className="font-mono text-sm"
            />
            <Button variant="primary" onClick={handleSend} disabled={loading}>
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
              Send
            </Button>
          </div>
          <p className="truncate font-mono text-xs text-muted-foreground">{fullUrl}</p>

          <div>
            <p className="mb-2 text-xs text-muted-foreground">Quick examples:</p>
            <div className="flex flex-wrap gap-2">
              {exampleEndpoints.map((ex) => (
                <button
                  key={`${ex.method}-${ex.path}`}
                  type="button"
                  onClick={() => {
                    setMethod(ex.method);
                    setPath(ex.path);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full border border-border px-3 py-1 text-xs text-muted-foreground transition-colors hover:bg-surface-subtle hover:text-foreground"
                >
                  <span className={methodColors[ex.method].split(" ")[0]}>{ex.method}</span>
                  <span className="font-mono">{ex.path}</span>
                </button>
              ))}
            </div>
          </div>
        </CardContent>
      </Card>

      {error && (
        <Card className="border-danger/30">
          <CardContent className="pt-6">
            <p className="text-sm text-danger">{error}</p>
          </CardContent>
        </Card>
      )}

      {response && (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <CardTitle>Response</CardTitle>
            <Button
              variant="secondary"
              size="icon-sm"
              aria-label="Copy response"
              onClick={() => {
                navigator.clipboard.writeText(response);
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              }}
            >
              {copied ? <Check className="h-3.5 w-3.5 text-success" /> : <Copy className="h-3.5 w-3.5" />}
            </Button>
          </CardHeader>
          <CardContent>
            <pre className="overflow-x-auto rounded-xl bg-surface-subtle p-4 font-mono text-xs leading-relaxed sm:text-sm">
              <code>{response}</code>
            </pre>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
