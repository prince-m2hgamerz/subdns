"use client";

import { useEffect, useState } from "react";
import { useSession } from "next-auth/react";
import { redirect } from "next/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { LoadingState } from "@/components/ui/state";

type Activity = {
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

const ACTIVITY_TYPES = [
  "ALL",
  "DNS_CREATED",
  "DNS_DELETED",
  "DNS_UPDATED",
  "SUBDOMAIN_CREATED",
  "SUBDOMAIN_DELETED",
  "SUBDOMAIN_UPDATED",
  "LOGIN",
  "LOGOUT",
  "REGISTER",
  "API_REQUEST",
  "API_KEY_CREATED",
  "API_KEY_UPDATED",
  "API_KEY_DELETED",
  "SECURITY_EVENT",
  "PROXY_ENABLED",
  "PROXY_DISABLED",
];

const typeBadgeVariant: Record<string, "primary" | "success" | "destructive" | "warning" | "default"> = {
  DNS_CREATED: "success",
  DNS_DELETED: "destructive",
  DNS_UPDATED: "primary",
  SUBDOMAIN_CREATED: "success",
  SUBDOMAIN_DELETED: "destructive",
  SUBDOMAIN_UPDATED: "primary",
  LOGIN: "default",
  LOGOUT: "default",
  REGISTER: "primary",
  API_REQUEST: "default",
  API_KEY_CREATED: "warning",
  API_KEY_UPDATED: "warning",
  API_KEY_DELETED: "destructive",
  SECURITY_EVENT: "destructive",
  PROXY_ENABLED: "success",
  PROXY_DISABLED: "warning",
};

export default function AdminActivityPage() {
  const { status: authStatus } = useSession();
  const [activities, setActivities] = useState<Activity[]>([]);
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

    fetch(`/api/admin/activity?${params.toString()}`)
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error("Failed"))))
      .then((data) => {
        if (!active) return;
        setActivities(data.activities);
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
    return <LoadingState label="Loading activity log..." rows={5} />;
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-medium tracking-tight">Activity Log</h1>
        <p className="mt-1 text-sm text-muted-foreground tabular-nums">{pagination.total} total events</p>
      </div>

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <CardTitle className="text-base">Events</CardTitle>
            <select
              value={typeFilter}
              onChange={(e) => {
                setTypeFilter(e.target.value);
                setPage(1);
              }}
              className="h-10 rounded-xl border border-border bg-card px-3 text-sm text-foreground"
            >
              {ACTIVITY_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t === "ALL" ? "All Types" : t.replace(/_/g, " ")}
                </option>
              ))}
            </select>
          </div>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs uppercase text-muted-foreground">
                  <th className="px-3 py-2.5 font-medium">Type</th>
                  <th className="px-3 py-2.5 font-medium">Description</th>
                  <th className="px-3 py-2.5 font-medium">User</th>
                  <th className="px-3 py-2.5 font-medium">IP Address</th>
                  <th className="px-3 py-2.5 font-medium">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {activities.map((a) => (
                  <tr key={a.id} className="hover:bg-surface-subtle/50">
                    <td className="px-3 py-3">
                      <Badge variant={typeBadgeVariant[a.type] ?? "default"}>{a.type.replace(/_/g, " ")}</Badge>
                    </td>
                    <td className="max-w-xs truncate px-3 py-3">{a.description}</td>
                    <td className="px-3 py-3 text-xs">{a.user?.email || "—"}</td>
                    <td className="px-3 py-3 font-mono text-xs">{a.ip || "—"}</td>
                    <td className="px-3 py-3 text-xs text-muted-foreground">
                      {new Date(a.createdAt).toLocaleString()}
                    </td>
                  </tr>
                ))}
                {activities.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-12 text-center text-sm text-muted-foreground">
                      No activity found.
                    </td>
                  </tr>
                )}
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
        </CardContent>
      </Card>
    </div>
  );
}
