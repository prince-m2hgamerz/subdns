"use client";

import { useState, useEffect } from "react";
import { useParams } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import type { InvoiceData } from "@/types/invoice";
import { Button } from "@/components/ui/button";
import { ErrorState, LoadingState } from "@/components/ui/state";
import {
  InvoiceLayout,
  InvoiceHeader,
  InvoiceCompanyInfo,
  InvoiceBillingInfo,
  InvoiceTable,
  InvoiceSummary,
  InvoicePaymentInfo,
  InvoiceSubscriptionInfo,
  InvoiceFooter,
  InvoiceActions,
} from "@/components/invoice";

export default function InvoiceDetailPage() {
  const params = useParams();
  const orderId = params.orderId as string;

  const [invoice, setInvoice] = useState<InvoiceData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!orderId) return;
    fetch(`/api/billing/invoices/${orderId}`)
      .then(async (r) => {
        if (!r.ok) {
          const body = await r.json().catch(() => ({}));
          throw new Error(body.error || "Failed to load invoice");
        }
        return r.json();
      })
      .then((res) => {
        if (res.invoice) setInvoice(res.invoice);
        else throw new Error("Invoice data not found");
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, [orderId]);

  if (loading) {
    return (
      <div className="mx-auto max-w-4xl">
        <LoadingState label="Loading invoice..." rows={5} />
      </div>
    );
  }

  if (error || !invoice) {
    return (
      <div className="mx-auto max-w-lg py-10">
        <ErrorState
          title="Invoice not found"
          description={error || "This invoice does not exist."}
          action={
            <Link href="/dashboard/billing">
              <Button variant="secondary" size="sm">
                <ArrowLeft className="h-4 w-4" />
                Back to billing
              </Button>
            </Link>
          }
        />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link
          href="/dashboard/billing"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to billing
        </Link>
        <InvoiceActions orderId={orderId} />
      </div>

      <InvoiceLayout>
        <InvoiceHeader
          orderRef={invoice.orderRef}
          issueDate={invoice.issueDate}
          dueDate={invoice.dueDate}
          status={invoice.status}
        />

        <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 print:gap-8">
          <InvoiceCompanyInfo name="M2H Web Solution" email="support@m2hio.in" />
          <InvoiceBillingInfo name={invoice.customer.name} email={invoice.customer.email} />
        </div>

        <InvoiceTable items={invoice.items} />

        <InvoiceSummary
          subtotal={invoice.amount}
          gstRate={invoice.gstRate}
          gstAmount={invoice.gstAmount}
          total={invoice.total}
        />

        <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 print:gap-8">
          <InvoicePaymentInfo
            paymentMethod={invoice.paymentMethod}
            transactionId={invoice.transactionId}
            paidAt={invoice.paidAt}
          />
          <InvoiceSubscriptionInfo
            planName={invoice.planName}
            nextRenewal={invoice.nextRenewal}
          />
        </div>

        <InvoiceFooter />
      </InvoiceLayout>
    </div>
  );
}
