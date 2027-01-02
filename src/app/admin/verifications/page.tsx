"use client";

import { useEffect, useState, useCallback } from "react";
import { useSession } from "next-auth/react";
import { redirect } from "next/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState, LoadingState } from "@/components/ui/state";
import { ShieldCheck, Check, X, Ban } from "lucide-react";

type AdminVerificationItem = {
  id: string;
  provider: "vercel" | "netlify";
  status: "PENDING_APPROVAL" | "ACTIVE" | "REJECTED" | "REVOKED";
  fqdn: string;
  targetHostname: string;
  value: string;
  reviewNote: string | null;
  createdAt: string;
  user: { id: string; name: string | null; email: string } | null;
  subdomain: { id: string; name: string; domain: string; full_domain: string; status: string } | null;
};

const STATUS_FILTERS = ["PENDING_APPROVAL", "ACTIVE", "REJECTED", "REVOKED", "ALL"] as const;

export default function AdminVerificationsPage() {
  const { status: authStatus } = useSession();
  const [items, setItems] = useState<AdminVerificationItem[]>([]);
  const [statusFilter, setStatusFilter] = useState<string>("PENDING_APPROVAL");
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState("");

  const reloadItems = useCallback(async (filter: string) => {
    setLoading(true);
    setError("");
    try {
      const qs = new URLSearchParams();
      if (filter && filter !== "ALL") qs.set("status", filter);
      const res = await fetch(`/api/admin/verifications?${qs.toString()}`);
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.error || "Failed loading verification queue");
      }
      const data = await res.json();
      setItems(data.verifications || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed loading verifications");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (authStatus === "unauthenticated") redirect("/auth/login");
    if (authStatus !== "authenticated") return;
    let active = true;
    const qs = new URLSearchParams();
    if (statusFilter && statusFilter !== "ALL") qs.set("status", statusFilter);
    fetch(`/api/admin/verifications?${qs.toString()}`)
      .then(async (res) => {
        if (!res.ok) {
          const d = await res.json().catch(() => ({}));
          throw new Error(d.error || "Failed loading verification queue");
        }
        return res.json();
      })
      .then((data) => {
        if (active) setItems(data.verifications || []);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : "Failed loading verifications");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [authStatus, statusFilter]);

  const handleAction = async (id: string, action: "approve" | "reject" | "revoke") => {
    const note = window.prompt(`Optional admin note for ${action}:`, "");
    if (note === null) return;

    setBusyId(id);
    setError("");
    try {
      const res = await fetch("/api/admin/verifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, action, reviewNote: note || null }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || `Failed to ${action} verification`);
      }
      await reloadItems(statusFilter);
    } catch (err) {
      setError(err instanceof Error ? err.message : `Failed to ${action} verification`);
    } finally {
      setBusyId(null);
    }
  };

  if (authStatus === "loading" || loading) {
    return <LoadingState label="Loading domain verification queue..." rows={5} />;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-medium tracking-tight">Domain Verifications</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Review parent-level Netlify tokens (`verified-for-netlify`) before publishing to Cloudflare, and audit Vercel `_vercel` verifications.
          </p>
        </div>

        <select
          aria-label="Filter verifications by status"
          value={statusFilter}
          onChange={(e) => {
            setLoading(true);
            setStatusFilter(e.target.value);
          }}
          className="h-10 rounded-xl border border-border bg-card px-3 text-sm text-foreground"
        >
          {STATUS_FILTERS.map((s) => (
            <option key={s} value={s}>
              {s === "ALL" ? "All statuses" : s.replace("_", " ")}
            </option>
          ))}
        </select>
      </div>

      {error && (
        <div className="rounded-2xl bg-danger-muted px-4 py-3 text-sm text-danger">{error}</div>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <ShieldCheck className="h-4 w-4" /> Verification Queue ({items.length})
          </CardTitle>
        </CardHeader>
        <CardContent>
          {items.length === 0 ? (
            <EmptyState
              icon={ShieldCheck}
              title="No matching verification requests"
              description="Parent-level Netlify verification requests and Vercel verification records will appear here."
            />
          ) : (
            <div className="divide-y divide-border">
              {items.map((item) => (
                <div
                  key={item.id}
                  className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0 lg:flex-row lg:items-center lg:justify-between"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="outline" className="uppercase font-mono text-[10px]">
                        {item.provider}
                      </Badge>
                      <Badge
                        variant={
                          item.status === "ACTIVE"
                            ? "success"
                            : item.status === "PENDING_APPROVAL"
                              ? "warning"
                              : "destructive"
                        }
                      >
                        {item.status.replace("_", " ")}
                      </Badge>
                      <span className="font-mono text-xs font-medium text-foreground">{item.fqdn}</span>
                      <span className="text-xs text-muted-foreground">→ {item.targetHostname}</span>
                    </div>
                    <p className="break-all font-mono text-xs text-muted-foreground">{item.value}</p>
                    <p className="text-xs text-subtle-foreground">
                      User: {item.user?.email || "—"} · Subdomain status: {item.subdomain?.status || "—"} ·{" "}
                      {new Date(item.createdAt).toLocaleString()}
                    </p>
                    {item.reviewNote && (
                      <p className="text-xs text-muted-foreground">Note: {item.reviewNote}</p>
                    )}
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    {item.status === "PENDING_APPROVAL" && (
                      <>
                        <Button
                          size="sm"
                          variant="primary"
                          disabled={busyId === item.id}
                          onClick={() => handleAction(item.id, "approve")}
                        >
                          <Check className="h-3.5 w-3.5" /> Approve &amp; Publish
                        </Button>
                        <Button
                          size="sm"
                          variant="destructive"
                          disabled={busyId === item.id}
                          onClick={() => handleAction(item.id, "reject")}
                        >
                          <X className="h-3.5 w-3.5" /> Reject
                        </Button>
                      </>
                    )}
                    {item.status === "ACTIVE" && (
                      <Button
                        size="sm"
                        variant="destructive"
                        disabled={busyId === item.id}
                        onClick={() => handleAction(item.id, "revoke")}
                      >
                        <Ban className="h-3.5 w-3.5" /> Revoke &amp; Remove
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
