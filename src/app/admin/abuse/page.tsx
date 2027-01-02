"use client";

import { useEffect, useState } from "react";
import { useSession } from "next-auth/react";
import { redirect } from "next/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { EmptyState, LoadingState } from "@/components/ui/state";
import { ShieldAlert } from "lucide-react";

type AbuseFlag = {
  id: string;
  subdomainName: string;
  targetDomain: string;
  score: number;
  signals: { name: string; points: number; description?: string; detail?: string }[];
  verdict: string;
  reviewStatus: string;
  reviewNote: string | null;
  llmVerdict: { isAbusive: boolean; confidence: string; reason: string; categories: string[] } | null;
  createdAt: string;
  user: { id: string; name: string | null; email: string } | null;
};

type Pagination = {
  page: number;
  limit: number;
  total: number;
  pages: number;
};

const STATUS_OPTIONS = ["pending", "approved", "rejected", "all"];

const verdictBadge: Record<string, "destructive" | "warning" | "default"> = {
  block: "destructive",
  review_sync: "warning",
  review_async: "default",
};

const statusBadge: Record<string, "destructive" | "warning" | "default" | "primary"> = {
  pending: "warning",
  approved: "primary",
  rejected: "destructive",
};

export default function AdminAbusePage() {
  const { status: authStatus } = useSession();
  const [flags, setFlags] = useState<AbuseFlag[]>([]);
  const [pagination, setPagination] = useState<Pagination>({ page: 1, limit: 20, total: 0, pages: 0 });
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState("pending");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);

  useEffect(() => {
    if (authStatus === "unauthenticated") redirect("/auth/login");
    if (authStatus !== "authenticated") return;
    let active = true;
    const params = new URLSearchParams({ page: String(page), limit: "20" });
    if (statusFilter !== "all") params.set("status", statusFilter);
    if (search.trim()) params.set("search", search.trim());

    fetch(`/api/admin/abuse?${params.toString()}`)
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error("Failed"))))
      .then((data) => {
        if (!active) return;
        setFlags(data.flags);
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
  }, [authStatus, statusFilter, search, page]);

  const reloadFlags = async (targetPage: number) => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(targetPage), limit: "20" });
      if (statusFilter !== "all") params.set("status", statusFilter);
      if (search.trim()) params.set("search", search.trim());
      const res = await fetch(`/api/admin/abuse?${params.toString()}`);
      if (!res.ok) throw new Error("Failed");
      const data = await res.json();
      setFlags(data.flags);
      setPagination(data.pagination);
    } finally {
      setLoading(false);
    }
  };

  const handleReview = async (
    id: string,
    reviewStatus: string,
    options?: { takedown?: boolean; banUser?: boolean; restore?: boolean },
  ) => {
    const note = window.prompt(`Enter a note for ${reviewStatus} (optional):`);
    if (note === null) return;
    const res = await fetch("/api/admin/abuse", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id,
        reviewStatus,
        reviewNote: note || null,
        takedown: options?.takedown ?? true,
        banUser: options?.banUser ?? false,
        restore: options?.restore ?? false,
      }),
    });
    if (res.ok) {
      await reloadFlags(page);
    }
  };

  if (authStatus === "loading" || loading) {
    return <LoadingState label="Loading abuse flags..." rows={5} />;
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-medium tracking-tight">Abuse Flags</h1>
        <p className="mt-1 text-sm text-muted-foreground tabular-nums">{pagination.total} total flags</p>
      </div>

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <CardTitle className="text-base">Flagged Subdomains</CardTitle>
            <div className="flex flex-wrap items-center gap-2">
              <Input
                type="text"
                placeholder="Search name or domain..."
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                className="w-full sm:w-56"
              />
              <select
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value);
                  setPage(1);
                }}
                className="h-10 rounded-xl border border-border bg-card px-3 text-sm text-foreground"
              >
                {STATUS_OPTIONS.map((s) => (
                  <option key={s} value={s}>
                    {s === "all" ? "All Status" : s.charAt(0).toUpperCase() + s.slice(1)}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {flags.length === 0 ? (
            <EmptyState
              icon={ShieldAlert}
              title="No abuse flags found"
              description="No flagged subdomains match your current filter."
            />
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-border text-left text-xs uppercase text-muted-foreground">
                      <th className="px-3 py-2.5 font-medium">Subdomain</th>
                      <th className="px-3 py-2.5 font-medium">Target</th>
                      <th className="px-3 py-2.5 font-medium">Score</th>
                      <th className="px-3 py-2.5 font-medium">Verdict</th>
                      <th className="px-3 py-2.5 font-medium">Status</th>
                      <th className="px-3 py-2.5 font-medium">User</th>
                      <th className="px-3 py-2.5 font-medium">Date</th>
                      <th className="px-3 py-2.5 font-medium">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {flags.map((f) => (
                      <tr key={f.id} className="hover:bg-surface-subtle/50">
                        <td className="px-3 py-3 font-mono text-xs">{f.subdomainName || "—"}</td>
                        <td className="px-3 py-3 font-mono text-xs">{f.targetDomain || "—"}</td>
                        <td className="px-3 py-3">
                          <span
                            className={`font-mono text-xs font-medium tabular-nums ${
                              f.score >= 60 ? "text-danger" : f.score >= 30 ? "text-warning" : "text-foreground"
                            }`}
                          >
                            {f.score}
                          </span>
                          {Array.isArray(f.signals) && f.signals.length > 0 && (
                            <p className="mt-0.5 text-[11px] text-muted-foreground">
                              {f.signals.map((s) => `${s.name}(+${s.points})`).join(", ")}
                            </p>
                          )}
                        </td>
                        <td className="px-3 py-3">
                          <Badge variant={verdictBadge[f.verdict] ?? "default"}>
                            {f.verdict.replace(/_/g, " ")}
                          </Badge>
                        </td>
                        <td className="px-3 py-3">
                          <Badge variant={statusBadge[f.reviewStatus] ?? "default"}>{f.reviewStatus}</Badge>
                        </td>
                        <td className="px-3 py-3 text-xs">{f.user?.email || "—"}</td>
                        <td className="px-3 py-3 text-xs text-muted-foreground">
                          {new Date(f.createdAt).toLocaleDateString()}
                        </td>
                        <td className="px-3 py-3">
                          {f.reviewStatus === "pending" ? (
                            <div className="flex flex-wrap gap-1.5">
                              <Button
                                variant="outline"
                                size="sm"
                                className="border-success/40 text-success hover:bg-success-muted"
                                onClick={() => handleReview(f.id, "approved")}
                              >
                                Approve
                              </Button>
                              <Button
                                variant="outline"
                                size="sm"
                                className="border-danger/40 text-danger hover:bg-danger-muted"
                                onClick={() => handleReview(f.id, "rejected", { takedown: true })}
                              >
                                Takedown
                              </Button>
                              <Button
                                variant="outline"
                                size="sm"
                                className="border-danger/60 text-danger hover:bg-danger-muted"
                                onClick={() =>
                                  handleReview(f.id, "rejected", { takedown: true, banUser: true })
                                }
                              >
                                Takedown + Ban
                              </Button>
                            </div>
                          ) : f.reviewStatus === "rejected" ? (
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-xs text-muted-foreground">{f.reviewStatus}</span>
                              <Button
                                variant="outline"
                                size="sm"
                                className="border-success/40 text-success hover:bg-success-muted"
                                onClick={() => handleReview(f.id, "approved", { restore: true })}
                              >
                                Restore
                              </Button>
                            </div>
                          ) : (
                            <span className="text-xs text-muted-foreground">{f.reviewStatus}</span>
                          )}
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
