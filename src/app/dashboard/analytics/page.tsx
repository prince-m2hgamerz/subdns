"use client";

import { useState, useEffect } from "react";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { EmptyState, LoadingState } from "@/components/ui/state";
import { BarChart3, Globe, Shield, TrendingUp } from "lucide-react";

interface DailyRow {
  date: string;
  queries: number;
  threats: number;
}

export default function AnalyticsPage() {
  const [daily, setDaily] = useState<DailyRow[]>([]);
  const [totalQueries, setTotalQueries] = useState(0);
  const [totalThreats, setTotalThreats] = useState(0);
  const [days, setDays] = useState(7);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    fetch(`/api/analytics/dns?days=${days}`)
      .then((r) => r.json())
      .then((res) => {
        if (active && res.success) {
          setDaily(res.daily || []);
          setTotalQueries(res.totalQueries || 0);
          setTotalThreats(res.totalThreats || 0);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [days]);

  const maxQueries = Math.max(...daily.map((d) => d.queries), 1);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-medium tracking-tight text-foreground">DNS Analytics</h1>
          <p className="mt-1 text-sm text-muted-foreground">Query volume and threat statistics</p>
        </div>
        <select
          value={days}
          onChange={(e) => {
            setLoading(true);
            setDays(Number(e.target.value));
          }}
          className="h-9 rounded-xl border border-border-strong bg-input px-3 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <option value={1}>Last 24h</option>
          <option value={7}>Last 7 days</option>
          <option value={30}>Last 30 days</option>
          <option value={90}>Last 90 days</option>
        </select>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <Card className="p-5">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-surface text-foreground border border-border">
              <Globe className="h-5 w-5" />
            </div>
            <div>
              <p className="text-xs font-medium text-muted-foreground">Total Queries</p>
              <p className="text-2xl font-medium tabular-nums text-foreground">
                {loading ? "—" : totalQueries.toLocaleString()}
              </p>
            </div>
          </div>
        </Card>
        <Card className="p-5">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-danger-muted text-danger">
              <Shield className="h-5 w-5" />
            </div>
            <div>
              <p className="text-xs font-medium text-muted-foreground">Threats Blocked</p>
              <p className="text-2xl font-medium tabular-nums text-foreground">
                {loading ? "—" : totalThreats.toLocaleString()}
              </p>
            </div>
          </div>
        </Card>
        <Card className="p-5">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-success-muted text-success">
              <TrendingUp className="h-5 w-5" />
            </div>
            <div>
              <p className="text-xs font-medium text-muted-foreground">Threat Rate</p>
              <p className="text-2xl font-medium tabular-nums text-foreground">
                {loading
                  ? "—"
                  : totalQueries > 0
                    ? `${((totalThreats / totalQueries) * 100).toFixed(1)}%`
                    : "0%"}
              </p>
            </div>
          </div>
        </Card>
      </div>

      {loading ? (
        <LoadingState label="Loading DNS analytics..." rows={4} />
      ) : (
        <Card className="p-5">
          <h2 className="mb-4 flex items-center gap-2 text-sm font-medium text-foreground">
            <BarChart3 className="h-4 w-4 text-muted-foreground" />
            Daily DNS Queries
          </h2>
          {daily.length === 0 ? (
            <EmptyState
              icon={BarChart3}
              title="No query data yet"
              description="Analytics will appear here once your subdomains receive DNS queries."
            />
          ) : (
            <div className="space-y-3">
              {daily.map((d) => (
                <div key={d.date} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-muted-foreground">
                      {new Date(d.date + "T00:00:00").toLocaleDateString("en-US", {
                        month: "short",
                        day: "numeric",
                      })}
                    </span>
                    <div className="flex items-center gap-3">
                      <span className="tabular-nums text-foreground">{d.queries} queries</span>
                      {d.threats > 0 && (
                        <Badge variant="destructive" className="h-4 px-1.5 text-[10px]">
                          {d.threats} blocked
                        </Badge>
                      )}
                    </div>
                  </div>
                  <div className="h-2.5 overflow-hidden rounded-full bg-surface-subtle">
                    <div
                      className="h-full rounded-full bg-primary transition-all duration-300"
                      style={{ width: `${(d.queries / maxQueries) * 100}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}
    </div>
  );
}
