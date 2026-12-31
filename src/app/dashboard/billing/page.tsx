"use client";

import { useState, useEffect, useMemo } from "react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { EmptyState, LoadingState } from "@/components/ui/state";
import { AlertTriangle, CreditCard, Download, Receipt, RefreshCw } from "lucide-react";
import Link from "next/link";
import type { Plan, PlanId } from "@/lib/plans";

interface Invoice {
  order_id: string;
  plan: string;
  plan_name: string;
  amount: number;
  amount_display: string;
  status: string;
  created_at: string;
}

interface BillingStatus {
  currentPlan: PlanId;
  activeSubscription: {
    orderId: string;
    plan: string;
    paidAt: string | null;
    expiresAt: string | null;
    daysRemaining: number | null;
    isDueSoon: boolean;
  } | null;
  actionRequired: {
    type: "OVERDUE" | "FAILED" | "DUE_SOON" | "PENDING";
    plan: PlanId;
    orderId?: string;
    title: string;
    description: string;
    payNowHref: string;
  } | null;
  planDetails?: Plan;
}

const statusVariant: Record<string, "success" | "warning" | "destructive" | "outline"> = {
  ACTIVE: "success",
  PENDING: "warning",
  FAILED: "destructive",
  EXPIRED: "outline",
  CANCELLED: "outline",
};

export default function BillingPage() {
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [billingStatus, setBillingStatus] = useState<BillingStatus | null>(null);
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    Promise.all([fetch("/api/billing/status"), fetch("/api/billing/invoices")])
      .then(async ([statusRes, invRes]) => {
        if (statusRes.ok) {
          const s = (await statusRes.json()) as BillingStatus;
          setBillingStatus(s);
        }
        if (invRes.ok) {
          const res = await invRes.json();
          if (res.invoices) setInvoices(res.invoices);
        }
      })
      .finally(() => setLoading(false));
  }, []);

  const filteredInvoices = useMemo(() => {
    if (statusFilter === "ALL") return invoices;
    return invoices.filter((i) => i.status === statusFilter);
  }, [invoices, statusFilter]);

  if (loading) {
    return (
      <div className="mx-auto max-w-4xl">
        <LoadingState label="Loading billing and invoices..." rows={4} />
      </div>
    );
  }

  const activeSub = billingStatus?.activeSubscription;
  const actionRequired = billingStatus?.actionRequired;
  const planName = billingStatus?.planDetails?.name || billingStatus?.currentPlan || "Bronze";
  const planPriceDisplay = billingStatus?.planDetails?.priceDisplay || "₹0";

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-medium tracking-tight text-foreground">Billing &amp; Subscriptions</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Manage renewals, overdue notices, failed payments, and downloadable GST invoices.
          </p>
        </div>
        <Link href="/dashboard/upgrade" className={buttonVariants({ variant: "primary", size: "sm" })}>
          {activeSub ? (
            <>
              <RefreshCw className="h-4 w-4" />
              Renew / Upgrade
            </>
          ) : (
            <>
              <CreditCard className="h-4 w-4" />
              Upgrade Plan
            </>
          )}
        </Link>
      </div>

      {actionRequired && (
        <div className="flex flex-col gap-4 rounded-2xl border border-danger/35 bg-danger-muted/60 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-danger" />
            <div>
              <p className="text-sm font-medium text-foreground">{actionRequired.title}</p>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                {actionRequired.description}
              </p>
            </div>
          </div>
          <Link
            href={actionRequired.payNowHref}
            className={buttonVariants({ variant: "primary", size: "sm", className: "shrink-0" })}
          >
            <CreditCard className="h-4 w-4" />
            Pay Now
          </Link>
        </div>
      )}

      <Card>
        <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="text-base">Current Subscription</CardTitle>
            <CardDescription>
              Active server-enforced billing tier and renewal window.
            </CardDescription>
          </div>
          <Badge variant={activeSub ? "success" : "outline"} className="w-fit">
            {planName} ({planPriceDisplay}/mo)
          </Badge>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 gap-4 rounded-xl border border-border bg-surface/60 p-4 sm:grid-cols-3">
            <div>
              <p className="text-xs text-muted-foreground">Billing Status</p>
              <p className="mt-1 text-sm font-medium text-foreground">
                {activeSub ? "Active Subscription" : "Free Tier (Bronze)"}
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Last Payment</p>
              <p className="mt-1 text-sm font-medium tabular-nums text-foreground">
                {activeSub?.paidAt ? new Date(activeSub.paidAt).toLocaleDateString() : "—"}
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Next Renewal / Expiry</p>
              <p className="mt-1 text-sm font-medium tabular-nums text-foreground">
                {activeSub?.expiresAt
                  ? `${new Date(activeSub.expiresAt).toLocaleDateString()} (${activeSub.daysRemaining}d left)`
                  : "Never expires"}
              </p>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <CardTitle className="text-base">Payment &amp; Invoice History</CardTitle>
          <div className="flex flex-wrap gap-1.5">
            {["ALL", "ACTIVE", "PENDING", "FAILED", "EXPIRED"].map((s) => (
              <Button
                key={s}
                variant={statusFilter === s ? "primary" : "outline"}
                size="sm"
                className="h-7 px-3 text-xs"
                onClick={() => setStatusFilter(s)}
              >
                {s === "ALL" ? "All" : s}
              </Button>
            ))}
          </div>
        </CardHeader>
        <CardContent>
          {filteredInvoices.length === 0 ? (
            <EmptyState
              icon={Receipt}
              title={invoices.length === 0 ? "No invoices yet" : `No ${statusFilter.toLowerCase()} invoices`}
              description="Invoices and payment receipts appear here when you upgrade or renew."
              action={
                <Link href="/dashboard/upgrade" className={buttonVariants({ variant: "primary", size: "sm" })}>
                  View Plans
                </Link>
              }
            />
          ) : (
            <div className="overflow-x-auto rounded-xl border border-border">
              <table className="w-full min-w-[600px] text-sm">
                <thead>
                  <tr className="border-b border-border bg-surface">
                    <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-muted-foreground">
                      Order
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-muted-foreground">
                      Plan
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-muted-foreground">
                      Amount
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-muted-foreground">
                      Date
                    </th>
                    <th className="px-4 py-3 text-right text-xs font-medium uppercase tracking-wider text-muted-foreground">
                      Status
                    </th>
                    <th className="px-4 py-3 text-right text-xs font-medium uppercase tracking-wider text-muted-foreground">
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {filteredInvoices.map((inv) => {
                    const needsPayment = ["PENDING", "FAILED", "EXPIRED"].includes(inv.status);
                    const payHref = `/dashboard/upgrade?plan=${encodeURIComponent(inv.plan)}&retry=${encodeURIComponent(inv.order_id)}&pay_now=1`;

                    return (
                      <tr key={inv.order_id} className="hover:bg-surface/60">
                        <td className="px-4 py-3">
                          <Link
                            href={`/dashboard/billing/${inv.order_id}`}
                            className="font-mono text-xs font-medium text-accent hover:underline"
                          >
                            {inv.order_id}
                          </Link>
                        </td>
                        <td className="px-4 py-3 text-foreground">{inv.plan_name}</td>
                        <td className="px-4 py-3 tabular-nums text-foreground">{inv.amount_display}</td>
                        <td className="px-4 py-3 tabular-nums text-muted-foreground">
                          {new Date(inv.created_at).toLocaleDateString()}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <Badge
                            variant={statusVariant[inv.status] ?? "outline"}
                            className="text-[11px]"
                          >
                            {inv.status}
                          </Badge>
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex items-center justify-end gap-2">
                            {needsPayment && (
                              <Link
                                href={payHref}
                                className={buttonVariants({ variant: "primary", size: "sm", className: "h-7 px-3 text-xs" })}
                              >
                                Pay Now
                              </Link>
                            )}
                            <Button
                              variant="outline"
                              size="icon-sm"
                              onClick={() => {
                                const a = document.createElement("a");
                                a.href = `/api/billing/invoices/${inv.order_id}/download`;
                                a.download = `invoice-${inv.order_id}.pdf`;
                                a.click();
                              }}
                              title="Download invoice"
                              aria-label="Download invoice"
                            >
                              <Download className="h-4 w-4" />
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
