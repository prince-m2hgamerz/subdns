"use client";

import { useEffect, useState, useCallback } from "react";
import { useSession } from "next-auth/react";
import { redirect } from "next/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { LoadingState } from "@/components/ui/state";
import { PLANS } from "@/lib/plans";
import { Loader2, Search, Mail } from "lucide-react";

type Subscription = {
  id: string;
  user_id: string;
  plan: string;
  order_id: string;
  order_amount: number;
  payment_session_id: string | null;
  paid_amount: number | null;
  status: "PENDING" | "ACTIVE" | "FAILED" | "CANCELLED" | "EXPIRED";
  paid_at: string | null;
  created_at: string;
  users: { email: string; name: string | null };
};

function getExpiry(paidAt: string | null): string | null {
  if (!paidAt) return null;
  const date = new Date(paidAt);
  date.setDate(date.getDate() + 30);
  return date.toISOString();
}

function isExpired(paidAt: string | null, nowMs: number): boolean {
  if (!paidAt) return true;
  const expiry = new Date(paidAt);
  expiry.setDate(expiry.getDate() + 30);
  return nowMs > expiry.getTime();
}

const statusStyles: Record<string, "default" | "primary" | "success" | "warning" | "destructive" | "info" | "outline"> = {
  ACTIVE: "success",
  PENDING: "warning",
  FAILED: "destructive",
  CANCELLED: "outline",
  EXPIRED: "outline",
};

export default function AdminSubscriptionsPage() {
  const { status } = useSession();
  const [subscriptions, setSubscriptions] = useState<Subscription[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [cancelling, setCancelling] = useState<string | null>(null);
  const [checkingDue, setCheckingDue] = useState(false);
  const [dueSummary, setDueSummary] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [nowMs] = useState(() => Date.now());
  const limit = 50;

  const refreshSubscriptions = useCallback(async () => {
    try {
      const params = new URLSearchParams({ status: statusFilter, page: String(page), limit: String(limit) });
      const res = await fetch(`/api/admin/subscriptions?${params}`);
      if (!res.ok) throw new Error("Failed to fetch");
      const data = await res.json();
      setSubscriptions(data.subscriptions ?? []);
      setTotal(data.total ?? 0);
    } catch {
      redirect("/auth/login");
    } finally {
      setLoading(false);
    }
  }, [statusFilter, page]);

  useEffect(() => {
    if (status === "unauthenticated") redirect("/auth/login");
    if (status !== "authenticated") return;
    let active = true;
    const params = new URLSearchParams({ status: statusFilter, page: String(page), limit: String(limit) });

    fetch(`/api/admin/subscriptions?${params}`)
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error("Failed"))))
      .then((data) => {
        if (!active) return;
        setSubscriptions(data.subscriptions ?? []);
        setTotal(data.total ?? 0);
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
  }, [status, statusFilter, page]);

  const cancelSubscription = async (subscriptionId: string) => {
    if (!confirm("Cancel this subscription? The user will be reverted to the Bronze plan.")) return;
    setCancelling(subscriptionId);
    try {
      const res = await fetch("/api/admin/subscriptions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ subscriptionId }),
      });
      if (!res.ok) throw new Error("Failed to cancel");
      await refreshSubscriptions();
    } finally {
      setCancelling(null);
    }
  };

  const sendDueReminders = async () => {
    setCheckingDue(true);
    setDueSummary(null);
    try {
      const res = await fetch("/api/admin/subscriptions/check-due", {
        method: "POST",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setDueSummary(data.error || "Failed to scan subscriptions");
      } else {
        setDueSummary(
          `Scanned ${data.scanned ?? 0} active subscription(s): sent ${data.remindersSent ?? 0} due reminder(s), downgraded ${data.expiredDowngraded ?? 0} expired.`,
        );
        await refreshSubscriptions();
      }
    } finally {
      setCheckingDue(false);
    }
  };

  const filtered = subscriptions.filter((s) => {
    if (!search) return true;
    const q = search.toLowerCase();
    return (
      (s.users?.email ?? "").toLowerCase().includes(q) ||
      (s.users?.name ?? "").toLowerCase().includes(q) ||
      s.order_id.toLowerCase().includes(q) ||
      s.plan.toLowerCase().includes(q)
    );
  });

  const totalPages = Math.ceil(total / limit);

  if (status === "loading" || loading) {
    return <LoadingState label="Loading subscriptions..." rows={5} />;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-medium tracking-tight">Subscriptions</h1>
          <p className="mt-1 text-sm text-muted-foreground tabular-nums">{total} total subscriptions</p>
        </div>
        <Button variant="secondary" size="sm" disabled={checkingDue} onClick={() => void sendDueReminders()}>
          {checkingDue ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Mail className="h-3.5 w-3.5" />}
          {checkingDue ? "Checking..." : "Send Due Reminders"}
        </Button>
      </div>

      {dueSummary && (
        <div className="rounded-xl border border-border bg-surface px-4 py-2.5 text-sm text-foreground">
          {dueSummary}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Search by email, name, order, or plan..."
            className="max-w-xs pl-9"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <select
          aria-label="Filter by status"
          className="h-10 rounded-xl border border-border bg-card px-3 text-sm text-foreground"
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            setPage(1);
          }}
        >
          <option value="ALL">All Status</option>
          <option value="ACTIVE">Active</option>
          <option value="PENDING">Pending</option>
          <option value="FAILED">Failed</option>
          <option value="CANCELLED">Cancelled</option>
          <option value="EXPIRED">Expired</option>
        </select>
      </div>

      <Card className="overflow-hidden">
        <CardHeader>
          <CardTitle className="text-base">All Subscriptions</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border bg-surface-subtle/50 text-left text-xs uppercase text-muted-foreground">
                  <th className="px-4 py-2.5 font-medium">User</th>
                  <th className="px-4 py-2.5 font-medium">Plan</th>
                  <th className="px-4 py-2.5 font-medium">Amount</th>
                  <th className="px-4 py-2.5 font-medium">Status</th>
                  <th className="px-4 py-2.5 font-medium">Paid At</th>
                  <th className="px-4 py-2.5 font-medium">Expires</th>
                  <th className="px-4 py-2.5 font-medium">Order ID</th>
                  <th className="px-4 py-2.5 font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filtered.map((s) => {
                  const planConfig = PLANS[s.plan as keyof typeof PLANS];
                  const expiry = getExpiry(s.paid_at);
                  const expired = s.status === "ACTIVE" && isExpired(s.paid_at, nowMs);
                  return (
                    <tr key={s.id} className="hover:bg-surface-subtle/50">
                      <td className="px-4 py-3">
                        <div className="flex flex-col">
                          <span className="font-medium">{s.users?.name || "—"}</span>
                          <span className="text-xs text-muted-foreground">{s.users?.email}</span>
                        </div>
                      </td>
                      <td className="px-4 py-3 font-medium">{planConfig?.name || s.plan}</td>
                      <td className="px-4 py-3 font-mono text-xs tabular-nums">
                        ₹{(s.paid_amount ?? s.order_amount).toFixed(2)}
                      </td>
                      <td className="px-4 py-3">
                        <Badge variant={expired ? "destructive" : (statusStyles[s.status] ?? "outline")}>
                          {expired ? "EXPIRED" : s.status}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 text-xs text-muted-foreground">
                        {s.paid_at ? new Date(s.paid_at).toLocaleString() : "—"}
                      </td>
                      <td className="px-4 py-3 text-xs text-muted-foreground">
                        {expiry ? new Date(expiry).toLocaleString() : "—"}
                      </td>
                      <td className="max-w-[120px] truncate px-4 py-3 font-mono text-xs text-muted-foreground">
                        {s.order_id}
                      </td>
                      <td className="px-4 py-3">
                        {s.status === "ACTIVE" && !expired && (
                          <Button
                            variant="destructive"
                            size="sm"
                            disabled={cancelling === s.id}
                            onClick={() => cancelSubscription(s.id)}
                          >
                            {cancelling === s.id ? <Loader2 size={14} className="animate-spin" /> : "Cancel"}
                          </Button>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {filtered.length === 0 && (
                  <tr>
                    <td colSpan={8} className="px-4 py-10 text-center text-sm text-muted-foreground">
                      No subscriptions match your filters
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      {totalPages > 1 && (
        <div className="flex items-center justify-center gap-2">
          <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>
            Previous
          </Button>
          <span className="text-xs text-muted-foreground tabular-nums">
            Page {page} of {totalPages}
          </span>
          <Button variant="outline" size="sm" disabled={page >= totalPages} onClick={() => setPage(page + 1)}>
            Next
          </Button>
        </div>
      )}
    </div>
  );
}
