"use client";

import { useState, useEffect, useCallback } from "react";
import { CheckCircle, XCircle, AlertCircle } from "lucide-react";
import { LoadingState, ErrorState } from "@/components/ui/state";
import { Button } from "@/components/ui/button";

interface ServiceItem {
  id: string;
  label: string;
  status?: string;
  responseTimeMs?: number | null;
}

interface StatusData {
  summary: {
    totalServices: number;
    operational: number;
    degraded: number;
    unknown: number;
  };
  services: ServiceItem[];
  stats: {
    subdomains: number;
    dnsRecords: number;
    users: number;
  };
}

const statusIcon = (status: string | null | undefined) => {
  switch (status) {
    case "UP":
      return <CheckCircle className="h-5 w-5 text-success" />;
    case "DOWN":
      return <XCircle className="h-5 w-5 text-danger" />;
    default:
      return <AlertCircle className="h-5 w-5 text-subtle-foreground" />;
  }
};

const statusLabel = (status: string | null | undefined) => {
  switch (status) {
    case "UP":
      return "Operational";
    case "DOWN":
      return "Down";
    default:
      return "Unknown";
  }
};

function ResponseTime({ ms }: { ms: number | null | undefined }) {
  if (ms == null) return null;
  const color = ms < 500 ? "text-success" : ms < 2000 ? "text-warning" : "text-danger";
  return <span className={`font-mono text-xs ${color}`}>{ms}ms</span>;
}

function ServiceCard({ item }: { item: ServiceItem }) {
  return (
    <div className="flex items-center justify-between rounded-2xl border border-border bg-surface p-4 sm:px-5">
      <div className="flex flex-col">
        <span className="font-medium text-foreground">{item.label}</span>
        {item.responseTimeMs != null && (
          <span className="mt-0.5">
            <ResponseTime ms={item.responseTimeMs} />
          </span>
        )}
      </div>
      <div className="flex items-center gap-2.5">
        <span className="text-sm text-muted-foreground">{statusLabel(item.status)}</span>
        {statusIcon(item.status)}
      </div>
    </div>
  );
}

export function StatusContent() {
  const [data, setData] = useState<StatusData | null>(null);
  const [error, setError] = useState(false);
  const [lastFetch, setLastFetch] = useState<Date | null>(null);

  const fetchStatus = useCallback(async () => {
    try {
      const res = await fetch("/api/status-page");
      if (res.ok) {
        setData(await res.json());
        setLastFetch(new Date());
        setError(false);
      } else {
        setError(true);
      }
    } catch {
      setError(true);
    }
  }, []);

  useEffect(() => {
    const initial = setTimeout(() => {
      void fetchStatus();
    }, 0);
    const interval = setInterval(() => {
      void fetchStatus();
    }, 30000);
    return () => {
      clearTimeout(initial);
      clearInterval(interval);
    };
  }, [fetchStatus]);

  if (!data && !error) {
    return (
      <section className="section-pad">
        <div className="container-marketing">
          <div className="mx-auto max-w-3xl">
            <LoadingState label="Checking live service status..." rows={4} />
          </div>
        </div>
      </section>
    );
  }

  const allOperational = data && data.summary.degraded === 0;

  return (
    <section className="section-pad">
      <div className="container-marketing">
        <div className="mx-auto max-w-3xl space-y-12">
          <div className="space-y-4">
            <div className="inline-flex items-center gap-2.5 rounded-full border border-border bg-surface px-4 py-1.5 text-sm font-medium text-foreground">
              <span
                className={`h-2.5 w-2.5 rounded-full ${
                  error
                    ? "bg-danger"
                    : allOperational
                      ? "bg-success"
                      : data!.summary.degraded > 0
                        ? "bg-danger"
                        : "bg-warning"
                }`}
              />
              <span>
                {error
                  ? "Status check failed"
                  : allOperational
                    ? "All systems operational"
                    : "Degraded performance"}
              </span>
            </div>

            <h1 className="display-xl text-foreground">
              {error
                ? "Unable to fetch status"
                : allOperational
                  ? "All systems operational"
                  : "Issues detected"}
            </h1>

            <p className="text-base leading-relaxed text-muted-foreground sm:text-lg">
              Live status of every service powering SubDNS. Auto-refreshes every 30 seconds.
            </p>
            {lastFetch && (
              <p className="font-mono text-xs text-subtle-foreground">
                Last checked: {lastFetch.toLocaleTimeString()}
              </p>
            )}
          </div>

          <section className="space-y-3 rounded-3xl border border-border bg-surface p-6 sm:p-7">
            <h2 className="text-xl font-medium text-foreground">What we monitor</h2>
            <div className="space-y-3 text-sm leading-relaxed text-muted-foreground">
              <p>
                Every service listed below is checked every 60 seconds for DNS resolution latency, API endpoint availability, website response times, and Cloudflare edge health. A service is marked{" "}
                <strong className="font-medium text-foreground">Operational</strong> when all probes return a successful response within acceptable latency thresholds.
              </p>
              <p>
                If you cannot reach your subdomain or see degraded status, contact support directly at{" "}
                <span className="font-medium text-foreground">subdns@m2hio.in</span>.
              </p>
            </div>
          </section>

          {data && (
            <>
              <section className="space-y-4">
                <h2 className="display-sm text-foreground">Services</h2>
                <div className="space-y-2.5">
                  {data.services.map((svc) => (
                    <ServiceCard key={svc.id} item={svc} />
                  ))}
                </div>
              </section>

              <section className="space-y-4">
                <h2 className="display-sm text-foreground">Live metrics</h2>
                <div className="grid gap-4 sm:grid-cols-3">
                  <div className="rounded-3xl border border-border bg-surface p-6 text-center">
                    <div className="text-3xl font-medium tracking-tight text-foreground">
                      {data.stats.subdomains.toLocaleString()}
                    </div>
                    <div className="mt-1 text-sm text-muted-foreground">Subdomains</div>
                  </div>
                  <div className="rounded-3xl border border-border bg-surface p-6 text-center">
                    <div className="text-3xl font-medium tracking-tight text-foreground">
                      {data.stats.dnsRecords.toLocaleString()}
                    </div>
                    <div className="mt-1 text-sm text-muted-foreground">DNS Records</div>
                  </div>
                  <div className="rounded-3xl border border-border bg-surface p-6 text-center">
                    <div className="text-3xl font-medium tracking-tight text-foreground">
                      {data.stats.users.toLocaleString()}
                    </div>
                    <div className="mt-1 text-sm text-muted-foreground">Users</div>
                  </div>
                </div>
              </section>
            </>
          )}

          {error && (
            <ErrorState
              title="Status API unavailable"
              description="Could not reach the status API. The page will retry automatically."
              action={
                <Button variant="secondary" size="md" onClick={() => void fetchStatus()}>
                  Retry now
                </Button>
              }
            />
          )}
        </div>
      </div>
    </section>
  );
}
