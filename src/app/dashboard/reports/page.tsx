"use client";

import { useSession } from "next-auth/react";
import { redirect } from "next/navigation";
import Link from "next/link";
import { useEffect, useState, useCallback } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { EmptyState, LoadingState } from "@/components/ui/state";
import { Bug, Plus } from "lucide-react";

interface Report {
  id: string;
  type: string;
  subject: string;
  description: string;
  status: string;
  priority: string;
  createdAt: string;
}

const priorityVariant: Record<string, "default" | "warning" | "destructive"> = {
  LOW: "default",
  MEDIUM: "warning",
  HIGH: "warning",
  CRITICAL: "destructive",
};

const statusVariant: Record<string, "info" | "warning" | "success" | "outline"> = {
  OPEN: "info",
  IN_PROGRESS: "warning",
  RESOLVED: "success",
  CLOSED: "outline",
};

export default function MyReportsPage() {
  const { status: authStatus } = useSession();
  const [reports, setReports] = useState<Report[]>([]);
  const [loading, setLoading] = useState(true);

  const fetchReports = useCallback(async () => {
    try {
      const res = await fetch("/api/report");
      if (res.ok) {
        const data = await res.json();
        setReports(data.reports ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (authStatus === "authenticated") void fetchReports();
  }, [authStatus, fetchReports]);

  if (authStatus === "unauthenticated") redirect("/auth/login");

  if (authStatus === "loading" || loading) {
    return <LoadingState label="Loading your reports..." rows={4} />;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-medium tracking-tight text-foreground">My Reports</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Track your submitted bug reports and feature requests
          </p>
        </div>
        <Link href="/dashboard/report">
          <Button variant="primary" size="sm">
            <Plus className="h-4 w-4" />
            New Report
          </Button>
        </Link>
      </div>

      {reports.length === 0 ? (
        <EmptyState
          icon={Bug}
          title="No reports yet"
          description="Submit a bug report or feature request to share feedback with the team."
          action={
            <Link href="/dashboard/report">
              <Button variant="primary" size="sm">Submit your first report</Button>
            </Link>
          }
        />
      ) : (
        <div className="space-y-3">
          {reports.map((r) => (
            <Card key={r.id}>
              <CardHeader className="pb-2">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="space-y-1">
                    <CardTitle className="text-base">{r.subject}</CardTitle>
                    <div className="text-xs text-muted-foreground">
                      {(r.type ?? "").replace("_", " ")}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge variant={priorityVariant[r.priority] ?? "default"}>
                      {r.priority}
                    </Badge>
                    <Badge variant={statusVariant[r.status] ?? "outline"}>
                      {(r.status ?? "").replace("_", " ")}
                    </Badge>
                  </div>
                </div>
              </CardHeader>
              <CardContent>
                <p className="whitespace-pre-wrap text-sm text-muted-foreground">
                  {r.description}
                </p>
                <div className="mt-3 text-xs text-subtle-foreground">
                  {new Date(r.createdAt).toLocaleString()}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
