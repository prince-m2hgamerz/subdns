"use client";

import { useEffect, useState } from "react";
import { useSession } from "next-auth/react";
import { redirect } from "next/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { LoadingState } from "@/components/ui/state";
import { Activity, ShieldAlert, TrendingUp } from "lucide-react";

interface DailyRow {
  date: string;
  queries: number;
  threats: number;
}

export default function AdminAnalyticsPage() {
  const { status } = useSession();
  const [daily, setDaily] = useState<DailyRow[]>([]);
  const [totalQueries, setTotalQueries] = useState(0);
  const [totalThreats, setTotalThreats] = useState(0);
  const [loading, setLoading] = useState(true);
  const [days, setDays] = useState(7);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);

  useEffect(() => {
    if (status === "unauthenticated") redirect("/auth/login");
    if (status !== "authenticated") return;
    let active = true;

    const load = () => {
      fetch(`/api/admin/analytics/dns?days=${days}`)
        .then((res) => (res.ok ? res.json() : Promise.reject(new Error("Failed"))))
        .then((json) => {
          if (!active) return;
          setDaily(json.daily ?? []);
          setTotalQueries(json.totalQueries ?? 0);
          setTotalThreats(json.totalThreats ?? 0);
          setLastUpdated(new Date());
        })
        .catch(() => {
          if (active) redirect("/auth/login");
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    };

    load();
    const interval = setInterval(load, 30000);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [status, days]);

  const maxQueries = Math.max(...daily.map((d) => d.queries), 1);
  const blockRate = totalQueries > 0 ? ((totalThreats / totalQueries) * 100).toFixed(1) : "0.0";

  if (status === "loading" || loading) {
    return <LoadingState label="Loading DNS analytics..." rows={4} />;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-medium tracking-tight">DNS Analytics</h1>
          <p className="mt-1 text-sm text-muted-foreground">Platform-wide DNS query analytics</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {lastUpdated && (
            <span className="text-xs text-subtle-foreground">
              Last updated: {lastUpdated.toLocaleTimeString()}
            </span>
          )}
          <span className="flex items-center gap-1.5 rounded-full bg-success-muted px-2.5 py-1 text-xs font-medium text-success">
            <span className="h-1.5 w-1.5 rounded-full bg-success" />
            Live
          </span>
          <select
            className="h-9 rounded-xl border border-border bg-card px-3 text-sm text-foreground"
            value={days}
            onChange={(e) => {
              setLoading(true);
              setDays(parseInt(e.target.value));
            }}
          >
            <option value={7}>Last 7 days</option>
            <option value={14}>Last 14 days</option>
            <option value={30}>Last 30 days</option>
          </select>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Total Queries</CardTitle>
            <Activity size={16} className="text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-medium tracking-tight tabular-nums">{totalQueries.toLocaleString()}</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Threats Blocked</CardTitle>
            <ShieldAlert size={16} className="text-danger" />
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-medium tracking-tight text-danger tabular-nums">
              {totalThreats.toLocaleString()}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Block Rate</CardTitle>
            <TrendingUp size={16} className="text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-medium tracking-tight tabular-nums">{blockRate}%</p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Daily Queries &amp; Threats</CardTitle>
        </CardHeader>
        <CardContent>
          {daily.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">
              No analytics data available for this period.
            </p>
          ) : (
            <div className="space-y-4">
              {daily.map((d) => {
                const queryPct = (d.queries / maxQueries) * 100;
                const threatPct = d.queries > 0 ? (d.threats / d.queries) * 100 : 0;
                return (
                  <div key={d.date}>
                    <div className="mb-1.5 flex items-center justify-between text-sm">
                      <span className="font-medium">
                        {new Date(d.date + "T00:00:00").toLocaleDateString("en-US", {
                          weekday: "short",
                          month: "short",
                          day: "numeric",
                        })}
                      </span>
                      <span className="text-xs text-muted-foreground tabular-nums">
                        {d.queries} queries
                        {d.threats > 0 && <span className="ml-2 text-danger">{d.threats} threats</span>}
                      </span>
                    </div>
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-surface-subtle">
                          <div
                            className="h-full rounded-full bg-info transition-all"
                            style={{ width: `${Math.max(queryPct, 2)}%` }}
                          />
                        </div>
                        <span className="w-10 text-right text-xs text-muted-foreground tabular-nums">{d.queries}</span>
                      </div>
                      {d.threats > 0 && (
                        <div className="flex items-center gap-2">
                          <div className="h-2 flex-1 overflow-hidden rounded-full bg-surface-subtle">
                            <div
                              className="h-full rounded-full bg-danger transition-all"
                              style={{ width: `${Math.max(threatPct, 1)}%` }}
                            />
                          </div>
                          <span className="w-10 text-right text-xs text-muted-foreground tabular-nums">{d.threats}</span>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
