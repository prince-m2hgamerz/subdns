"use client";

import { useState, useEffect } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState, LoadingState } from "@/components/ui/state";
import { Download, Receipt } from "lucide-react";
import Link from "next/link";

interface Invoice {
  order_id: string;
  plan: string;
  plan_name: string;
  amount: number;
  amount_display: string;
  status: string;
  created_at: string;
}

export default function BillingPage() {
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch("/api/billing/invoices")
      .then((r) => r.json())
      .then((res) => {
        if (res.invoices) setInvoices(res.invoices);
      })
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="text-xl font-medium tracking-tight text-foreground">Billing</h1>
        <p className="mt-1 text-sm text-muted-foreground">View your payment history and invoices</p>
      </div>

      {loading ? (
        <LoadingState label="Loading invoices..." rows={3} />
      ) : (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Invoice History</CardTitle>
          </CardHeader>
          <CardContent>
            {invoices.length === 0 ? (
              <EmptyState
                icon={Receipt}
                title="No invoices yet"
                description="Invoices will appear here when you upgrade to a paid plan."
                action={
                  <Link href="/dashboard/upgrade">
                    <Button variant="primary" size="sm">Upgrade plan</Button>
                  </Link>
                }
              />
            ) : (
              <div className="overflow-x-auto rounded-xl border border-border">
                <table className="w-full text-sm">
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
                      <th className="w-12 px-4 py-3" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {invoices.map((inv) => (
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
                            variant={inv.status === "ACTIVE" ? "success" : "outline"}
                            className="text-[11px]"
                          >
                            {inv.status}
                          </Badge>
                        </td>
                        <td className="px-4 py-3 text-right">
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
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
