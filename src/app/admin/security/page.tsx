"use client";

import { useEffect, useState } from "react";
import { useSession } from "next-auth/react";
import { redirect } from "next/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState, LoadingState } from "@/components/ui/state";
import { Shield } from "lucide-react";

type SecurityEvent = {
  id: string;
  type: string;
  description: string;
  ip: string | null;
  userAgent: string | null;
  createdAt: string;
  user: { id: string; name: string | null; email: string } | null;
};

type Pagination = {
  page: number;
  limit: number;
  total: number;
  pages: number;
};

const SECURITY_TYPES = ["ALL", "SECURITY_EVENT", "LOGIN", "API_KEY_CREATED", "API_KEY_UPDATED", "API_KEY_DELETED"];

const securityBadgeVariant: Record<string, "destructive" | "warning" | "default" | "primary"> = {
  SECURITY_EVENT: "destructive",
  LOGIN: "default",
  API_KEY_CREATED: "warning",
  API_KEY_UPDATED: "warning",
  API_KEY_DELETED: "destructive",
};

export default function AdminSecurityPage() {
  const { status: authStatus } = useSession();
  const [events, setEvents] = useState<SecurityEvent[]>([]);
  const [pagination, setPagination] = useState<Pagination>({ page: 1, limit: 20, total: 0, pages: 0 });
  const [loading, setLoading] = useState(true);
  const [typeFilter, setTypeFilter] = useState("ALL");
  const [page, setPage] = useState(1);

  useEffect(() => {
    if (authStatus === "unauthenticated") redirect("/auth/login");
    if (authStatus !== "authenticated") return;
    let active = true;
    const params = new URLSearchParams({ page: String(page), limit: "20" });
    if (typeFilter !== "ALL") params.set("type", typeFilter);

    fetch(`/api/admin/security?${params.toString()}`)
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error("Failed"))))
      .then((data) => {
        if (!active) return;
        setEvents(data.events);
        setPagination(data.pagination);
      })
      .catch(() => {
        if (active) redirect("/auth/login");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [authStatus, typeFilter, page]);

  if (authStatus === "loading" || loading) {
    return <LoadingState label="Loading security log..." rows={5} />;
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-medium tracking-tight">Security Events</h1>
        <p className="mt-1 text-sm text-muted-foreground tabular-nums">{pagination.total} total events</p>
      </div>

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <CardTitle className="text-base">Security Log</CardTitle>
            <select
              aria-label="Filter security event type"
              value={typeFilter}
              onChange={(e) => {
                setTypeFilter(e.target.value);
                setPage(1);
              }}
              className="h-10 rounded-xl border border-border bg-card px-3 text-sm text-foreground"
            >
              {SECURITY_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t === "ALL" ? "All Types" : t.replace(/_/g, " ")}
                </option>
              ))}
            </select>
          </div>
        </CardHeader>
        <CardContent>
          {events.length === 0 ? (
            <EmptyState
              icon={Shield}
              title="No security events recorded"
              description="Security-related events will appear here when triggered."
            />
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-border text-left text-xs uppercase text-muted-foreground">
                      <th className="px-3 py-2.5 font-medium">Event Type</th>
                      <th className="px-3 py-2.5 font-medium">Description</th>
                      <th className="px-3 py-2.5 font-medium">User</th>
                      <th className="px-3 py-2.5 font-medium">IP Address</th>
                      <th className="px-3 py-2.5 font-medium">User Agent</th>
                      <th className="px-3 py-2.5 font-medium">Timestamp</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {events.map((e) => (
                      <tr key={e.id} className="hover:bg-surface-subtle/50">
                        <td className="px-3 py-3">
                          <Badge variant={securityBadgeVariant[e.type] ?? "default"}>
                            {e.type.replace(/_/g, " ")}
                          </Badge>
                        </td>
                        <td className="max-w-xs truncate px-3 py-3">{e.description}</td>
                        <td className="px-3 py-3 text-xs">{e.user?.email || "—"}</td>
                        <td className="px-3 py-3 font-mono text-xs">{e.ip || "—"}</td>
                        <td className="max-w-[200px] truncate px-3 py-3 font-mono text-xs text-muted-foreground">
                          {e.userAgent || "—"}
                        </td>
                        <td className="px-3 py-3 text-xs text-muted-foreground">
                          {new Date(e.createdAt).toLocaleString()}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {pagination.pages > 1 && (
                <div className="mt-4 flex items-center justify-between">
                  <span className="text-xs text-muted-foreground tabular-nums">
                    Page {pagination.page} of {pagination.pages}
                  </span>
                  <div className="flex gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={page <= 1 || loading}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                    >
                      Previous
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={page >= pagination.pages || loading}
                      onClick={() => setPage((p) => p + 1)}
                    >
                      Next
                    </Button>
                  </div>
                </div>
              )}
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
