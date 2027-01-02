"use client";

import { useSession } from "next-auth/react";
import { redirect } from "next/navigation";
import { useEffect, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState, LoadingState } from "@/components/ui/state";
import { Bug } from "lucide-react";

interface Report {
  id: string;
  type: string;
  subject: string;
  description: string;
  status: string;
  priority: string;
  userId?: string | null;
  reporterEmail?: string | null;
  reportedDomain?: string | null;
  createdAt: string;
  user?: { name: string | null; email: string } | null;
}

const priorityVariants: Record<string, "outline" | "warning" | "destructive"> = {
  LOW: "outline",
  MEDIUM: "warning",
  HIGH: "warning",
  CRITICAL: "destructive",
};

const statusVariants: Record<string, "info" | "warning" | "success" | "outline"> = {
  OPEN: "info",
  IN_PROGRESS: "warning",
  RESOLVED: "success",
  CLOSED: "outline",
};

export default function AdminReportsPage() {
  const { status: authStatus } = useSession();
  const [reports, setReports] = useState<Report[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState("");

  useEffect(() => {
    if (authStatus !== "authenticated") return;
    let active = true;
    const url = filter ? `/api/report?status=${filter}` : "/api/report";
    fetch(url)
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error("Failed"))))
      .then((data) => {
        if (active) setReports(data.reports);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [authStatus, filter]);

  async function refreshReports() {
    setLoading(true);
    try {
      const url = filter ? `/api/report?status=${filter}` : "/api/report";
      const res = await fetch(url);
      if (res.ok) {
        const data = await res.json();
        setReports(data.reports);
      }
    } finally {
      setLoading(false);
    }
  }

  async function updateReport(id: string, updates: Record<string, string>) {
    const res = await fetch(`/api/report/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(updates),
    });
    if (res.ok) await refreshReports();
  }

  if (authStatus === "unauthenticated") redirect("/auth/login");

  if (authStatus === "loading") {
    return <LoadingState label="Loading reports..." rows={4} />;
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-medium tracking-tight">Reports</h1>
        <p className="mt-1 text-sm text-muted-foreground">User-submitted bug reports and feature requests</p>
      </div>

      <div className="flex flex-wrap gap-2">
        {["", "OPEN", "IN_PROGRESS", "RESOLVED", "CLOSED"].map((s) => (
          <Button key={s} variant={filter === s ? "primary" : "outline"} size="sm" onClick={() => setFilter(s)}>
            {s ? s.replace("_", " ") : "All"}
          </Button>
        ))}
      </div>

      {loading ? (
        <LoadingState label="Fetching reports..." rows={4} />
      ) : reports.length === 0 ? (
        <EmptyState icon={Bug} title="No reports found" description="No reports match the selected status filter." />
      ) : (
        <div className="space-y-3">
          {reports.map((r) => (
            <Card key={r.id}>
              <CardHeader className="pb-2">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="space-y-1">
                    <CardTitle className="text-base">{r.subject}</CardTitle>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                      <span>{(r.type ?? "").replace("_", " ")}</span>
                      <span>by {r.user?.name || r.user?.email || r.reporterEmail || "Anonymous reporter"}</span>
                      {r.reportedDomain && (
                        <span className="rounded-md bg-surface-subtle px-1.5 py-0.5 font-mono text-[11px] text-foreground">
                          {r.reportedDomain}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge variant={priorityVariants[r.priority] ?? "outline"}>{r.priority}</Badge>
                    <Badge variant={statusVariants[r.status] ?? "outline"}>
                      {(r.status ?? "").replace("_", " ")}
                    </Badge>
                  </div>
                </div>
              </CardHeader>
              <CardContent>
                <p className="whitespace-pre-wrap text-sm text-muted-foreground">{r.description}</p>
                <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-subtle-foreground">
                  <span>{new Date(r.createdAt).toLocaleString()}</span>

                  <select
                    aria-label="Report status"
                    className="ml-auto h-8 rounded-xl border border-border bg-card px-2.5 text-xs text-foreground"
                    value={r.status ?? ""}
                    onChange={(e) => updateReport(r.id, { status: e.target.value })}
                  >
                    <option value="OPEN">Open</option>
                    <option value="IN_PROGRESS">In Progress</option>
                    <option value="RESOLVED">Resolved</option>
                    <option value="CLOSED">Closed</option>
                  </select>

                  <select
                    aria-label="Report priority"
                    className="h-8 rounded-xl border border-border bg-card px-2.5 text-xs text-foreground"
                    value={r.priority ?? ""}
                    onChange={(e) => updateReport(r.id, { priority: e.target.value })}
                  >
                    <option value="LOW">Low</option>
                    <option value="MEDIUM">Medium</option>
                    <option value="HIGH">High</option>
                    <option value="CRITICAL">Critical</option>
                  </select>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
