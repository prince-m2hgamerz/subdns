"use client";

import { useState, useEffect, useCallback } from "react";
import { Card, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { LoadingState } from "@/components/ui/state";
import { Loader2, CheckCircle, XCircle, Clock, RefreshCw } from "lucide-react";

interface EndpointStatus {
  name: string;
  endpoint: string;
  status: "operational" | "degraded" | "down";
  latency: number;
  statusCode: number;
}

const PROBE_TARGETS = [
  { name: "Platform Status", endpoint: "/api/status-page" },
  { name: "Plans Catalog", endpoint: "/api/plans" },
  { name: "Domains Registry", endpoint: "/api/domains" },
  { name: "Phone Auth Health", endpoint: "/api/auth/phone/health" },
];

export default function ApiHealthPage() {
  const [endpoints, setEndpoints] = useState<EndpointStatus[]>([]);
  const [loading, setLoading] = useState(true);
  const [checkedAt, setCheckedAt] = useState<string>("");

  const runChecks = useCallback(async () => {
    setLoading(true);
    const results: EndpointStatus[] = await Promise.all(
      PROBE_TARGETS.map(async (target) => {
        const start = performance.now();
        try {
          const res = await fetch(target.endpoint, { cache: "no-store" });
          const latency = Math.max(1, Math.round(performance.now() - start));
          const status: EndpointStatus["status"] =
            res.ok ? (latency > 1500 ? "degraded" : "operational") : res.status >= 500 ? "down" : "operational";
          return {
            name: target.name,
            endpoint: target.endpoint,
            status,
            latency,
            statusCode: res.status,
          };
        } catch {
          return {
            name: target.name,
            endpoint: target.endpoint,
            status: "down" as const,
            latency: Math.max(1, Math.round(performance.now() - start)),
            statusCode: 0,
          };
        }
      }),
    );
    setEndpoints(results);
    setCheckedAt(new Date().toLocaleTimeString());
    setLoading(false);
  }, []);

  useEffect(() => {
    const t = setTimeout(() => {
      void runChecks();
    }, 0);
    return () => clearTimeout(t);
  }, [runChecks]);

  const overall =
    endpoints.length === 0 || endpoints.every((e) => e.status === "operational")
      ? "operational"
      : endpoints.some((e) => e.status === "down")
        ? "down"
        : "degraded";

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-medium tracking-tight">API Health</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Live endpoint reachability and response timing from your browser.
          </p>
        </div>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => void runChecks()}
          disabled={loading}
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          Re-check
        </Button>
      </div>

      <Card
        className={
          overall === "operational"
            ? "border-success/30"
            : overall === "degraded"
              ? "border-warning/30"
              : "border-danger/30"
        }
      >
        <CardHeader className="flex flex-row items-center justify-between gap-4">
          <div>
            <CardTitle>Service Status</CardTitle>
            <CardDescription>
              {loading
                ? "Running live checks..."
                : overall === "operational"
                  ? `All probed endpoints operational${checkedAt ? ` (checked at ${checkedAt})` : ""}`
                  : overall === "degraded"
                    ? "High latency detected on one or more endpoints"
                    : "Endpoint failure detected"}
            </CardDescription>
          </div>
          {loading ? (
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          ) : overall === "operational" ? (
            <CheckCircle className="h-5 w-5 text-success" />
          ) : (
            <XCircle className="h-5 w-5 text-danger" />
          )}
        </CardHeader>
      </Card>

      {loading ? (
        <LoadingState label="Checking endpoint health..." rows={4} />
      ) : (
        <div className="space-y-3">
          {endpoints.map((ep) => (
            <Card key={ep.name}>
              <div className="flex flex-wrap items-center justify-between gap-4 p-4">
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2">
                    <p className="text-sm font-medium">{ep.name}</p>
                    <Badge
                      variant={
                        ep.status === "operational"
                          ? "success"
                          : ep.status === "degraded"
                            ? "warning"
                            : "destructive"
                      }
                    >
                      {ep.status === "operational"
                        ? "Operational"
                        : ep.status === "degraded"
                          ? "Slow"
                          : "Down"}
                    </Badge>
                  </div>
                  <p className="truncate font-mono text-xs text-muted-foreground">
                    {ep.endpoint}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-4 text-xs text-muted-foreground tabular-nums">
                  <span className="flex items-center gap-1">
                    <Clock className="h-3 w-3" />
                    {ep.latency}ms
                  </span>
                  <span>HTTP {ep.statusCode || "ERR"}</span>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
