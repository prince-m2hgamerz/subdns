"use client";

import { Download, Printer, Copy, Check } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";

interface InvoiceActionsProps {
  orderId: string;
}

export function InvoiceActions({ orderId }: InvoiceActionsProps) {
  const [copied, setCopied] = useState(false);

  function handlePrint() {
    window.print();
  }

  function handleDownload() {
    const a = document.createElement("a");
    a.href = `/api/billing/invoices/${orderId}/download`;
    a.download = `invoice-${orderId}.pdf`;
    a.click();
  }

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(
        `${window.location.origin}/dashboard/billing/${orderId}`,
      );
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {}
  }

  return (
    <div className="flex flex-wrap items-center gap-2 print:hidden">
      <Button variant="secondary" size="sm" onClick={handlePrint}>
        <Printer className="h-3.5 w-3.5" />
        Print
      </Button>
      <Button variant="primary" size="sm" onClick={handleDownload}>
        <Download className="h-3.5 w-3.5" />
        Download PDF
      </Button>
      <Button variant="outline" size="sm" onClick={handleCopy}>
        {copied ? (
          <Check className="h-3.5 w-3.5 text-success" />
        ) : (
          <Copy className="h-3.5 w-3.5" />
        )}
        {copied ? "Copied" : "Share"}
      </Button>
    </div>
  );
}
