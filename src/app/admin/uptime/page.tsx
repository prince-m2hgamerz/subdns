"use client";

import { useEffect, useState, useCallback, Fragment } from "react";
import { useSession } from "next-auth/react";
import { redirect } from "next/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { LoadingState } from "@/components/ui/state";
import { Activity, CheckCircle, XCircle, ChevronDown, ChevronUp, RefreshCw } from "lucide-react";

interface RecentCheck {
  id: string;
  status: "UP" | "DOWN";
  statusCode: number | null;
  responseTimeMs: number | null;
  errorMessage: string | null;
  checkedAt: string;
}

interface AdminMonitor {
  id: string;
  label: string;
  url: string;
  isActive: boolean;
  lastStatus: "UP" | "DOWN" | "UNKNOWN" | null;
  lastCheckedAt: string | null;
  uptimePercentage: number;
  subdomainName: string | null;
  userName: string | null;
  userEmail: string | null;
  recentChecks: RecentCheck[];
}

export default function AdminUptimePage() {
  const { status } = useSession();
  const [monitors, setMonitors] = useState<AdminMonitor[]>([]);
  const [loading, setLoading] = useState(true);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [toggling, setToggling] = useState<string | null>(null);

  const refreshData = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/uptime");
      if (!res.ok) throw new Error("Failed to fetch");
      const json = await res.json();
      setMonitors(json.data ?? []);
      setLastUpdated(new Date());
    } catch {
      redirect("/auth/login");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (status === "unauthenticated") redirect("/auth/login");
    if (status !== "authenticated") return;
    let active = true;

    const load = () => {
      fetch("/api/admin/uptime")
        .then((res) => (res.ok ? res.json() : Promise.reject(new Error("Failed"))))
        .then((json) => {
          if (!active) return;
          setMonitors(json.data ?? []);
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
  }, [status]);

  const total = monitors.length;
  const upCount = monitors.filter((m) => m.lastStatus === "UP").length;
  const downCount = monitors.filter((m) => m.lastStatus === "DOWN").length;

  const statusBadge = (s: string | null) => {
    switch (s) {
      case "UP":
        return <Badge variant="success">UP</Badge>;
      case "DOWN":
        return <Badge variant="destructive">DOWN</Badge>;
      default:
        return <Badge variant="outline">UNKNOWN</Badge>;
    }
  };

  const handleToggle = async (id: string) => {
    setToggling(id);
    try {
      await fetch(`/api/uptime/${id}`, { method: "PATCH" });
      await refreshData();
    } finally {
      setToggling(null);
    }
  };

  const handleRunCheck = async (id: string) => {
    setToggling(id);
    try {
      await fetch(`/api/uptime/${id}`, { method: "POST" });
      await refreshData();
    } finally {
      setToggling(null);
    }
  };

  if (status === "loading" || loading) {
    return <LoadingState label="Loading uptime monitors..." rows={5} />;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-medium tracking-tight">Uptime Monitors</h1>
          <p className="mt-1 text-sm text-muted-foreground">All monitors across all users</p>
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
          <Button variant="outline" size="sm" onClick={refreshData}>
            <RefreshCw size={14} />
            Refresh
          </Button>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Total Monitors</CardTitle>
            <Activity size={16} className="text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-medium tracking-tight tabular-nums">{total}</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Healthy</CardTitle>
            <CheckCircle size={16} className="text-success" />
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-medium tracking-tight text-success tabular-nums">{upCount}</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Down</CardTitle>
            <XCircle size={16} className="text-danger" />
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-medium tracking-tight text-danger tabular-nums">{downCount}</p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">All Monitors</CardTitle>
        </CardHeader>
        <CardContent>
          {monitors.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">No monitors have been created yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border text-left text-xs uppercase text-muted-foreground">
                    <th className="pb-3 pr-4 font-medium">Monitor</th>
                    <th className="pb-3 pr-4 font-medium">User</th>
                    <th className="pb-3 pr-4 font-medium">Status</th>
                    <th className="pb-3 pr-4 font-medium">Uptime</th>
                    <th className="pb-3 pr-4 font-medium">Last Checked</th>
                    <th className="pb-3 pr-4 font-medium">Active</th>
                    <th className="pb-3 font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {monitors.map((m) => (
                    <Fragment key={m.id}>
                      <tr
                        className="cursor-pointer transition-colors hover:bg-surface-subtle/50"
                        onClick={() => setExpandedId(expandedId === m.id ? null : m.id)}
                      >
                        <td className="py-3 pr-4">
                          <div className="font-medium">{m.label}</div>
                          <div className="max-w-[200px] truncate font-mono text-xs text-muted-foreground">{m.url}</div>
                          {m.subdomainName && <div className="text-xs text-subtle-foreground">{m.subdomainName}</div>}
                        </td>
                        <td className="py-3 pr-4">
                          <div className="text-sm">{m.userName || "—"}</div>
                          <div className="text-xs text-muted-foreground">{m.userEmail || "—"}</div>
                        </td>
                        <td className="py-3 pr-4">{statusBadge(m.lastStatus)}</td>
                        <td className="py-3 pr-4">
                          <span
                            className={`font-mono text-sm font-medium tabular-nums ${
                              m.uptimePercentage >= 99
                                ? "text-success"
                                : m.uptimePercentage >= 95
                                  ? "text-warning"
                                  : "text-danger"
                            }`}
                          >
                            {m.uptimePercentage}%
                          </span>
                        </td>
                        <td className="py-3 pr-4 text-xs text-muted-foreground">
                          {m.lastCheckedAt ? new Date(m.lastCheckedAt).toLocaleString() : "Never"}
                        </td>
                        <td className="py-3 pr-4">
                          {m.isActive ? (
                            <Badge variant="success">Active</Badge>
                          ) : (
                            <Badge variant="outline">Paused</Badge>
                          )}
                        </td>
                        <td className="py-3">
                          <div className="flex items-center gap-1.5">
                            <Button
                              variant="outline"
                              size="sm"
                              disabled={toggling === m.id}
                              onClick={(e) => {
                                e.stopPropagation();
                                void handleToggle(m.id);
                              }}
                            >
                              {m.isActive ? "Pause" : "Activate"}
                            </Button>
                            <Button
                              variant="outline"
                              size="sm"
                              disabled={toggling === m.id}
                              onClick={(e) => {
                                e.stopPropagation();
                                void handleRunCheck(m.id);
                              }}
                            >
                              Check
                            </Button>
                            <button
                              type="button"
                              aria-label={expandedId === m.id ? "Collapse checks" : "Expand checks"}
                              className="ml-1 cursor-pointer text-muted-foreground hover:text-foreground"
                              onClick={(e) => {
                                e.stopPropagation();
                                setExpandedId(expandedId === m.id ? null : m.id);
                              }}
                            >
                              {expandedId === m.id ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                            </button>
                          </div>
                        </td>
                      </tr>
                      {expandedId === m.id && (
                        <tr>
                          <td colSpan={7} className="bg-surface-subtle/50 p-4">
                            <div className="space-y-2">
                              <p className="text-xs font-medium uppercase text-muted-foreground">Recent Checks</p>
                              {m.recentChecks.length === 0 ? (
                                <p className="text-sm text-muted-foreground">No checks recorded yet.</p>
                              ) : (
                                <div className="overflow-x-auto">
                                  <table className="w-full text-xs">
                                    <thead>
                                      <tr className="border-b border-border text-left text-[11px] uppercase text-muted-foreground">
                                        <th className="pb-2 pr-3 font-medium">Time</th>
                                        <th className="pb-2 pr-3 font-medium">Status</th>
                                        <th className="pb-2 pr-3 font-medium">Code</th>
                                        <th className="pb-2 pr-3 font-medium">Latency</th>
                                        <th className="pb-2 font-medium">Error</th>
                                      </tr>
                                    </thead>
                                    <tbody className="divide-y divide-border">
                                      {m.recentChecks.map((c) => (
                                        <tr key={c.id}>
                                          <td className="py-2 pr-3 text-muted-foreground">
                                            {new Date(c.checkedAt).toLocaleString()}
                                          </td>
                                          <td className="py-2 pr-3">
                                            <Badge variant={c.status === "UP" ? "success" : "destructive"}>
                                              {c.status}
                                            </Badge>
                                          </td>
                                          <td className="py-2 pr-3 font-mono tabular-nums">{c.statusCode ?? "—"}</td>
                                          <td className="py-2 pr-3 font-mono tabular-nums">
                                            {c.responseTimeMs != null ? `${c.responseTimeMs}ms` : "—"}
                                          </td>
                                          <td className="max-w-[200px] truncate py-2 text-danger">
                                            {c.errorMessage ?? "—"}
                                          </td>
                                        </tr>
                                      ))}
                                    </tbody>
                                  </table>
                                </div>
                              )}
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
