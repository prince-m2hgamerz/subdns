import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

interface InvoiceLayoutProps {
  children: ReactNode;
  className?: string;
}

export function InvoiceLayout({ children, className }: InvoiceLayoutProps) {
  return (
    <div
      className={cn(
        "mx-auto w-full max-w-[210mm] space-y-6 rounded-2xl border border-border bg-card p-6 sm:p-8 print:rounded-none print:border-0 print:bg-white print:p-0 print:text-black print:space-y-0",
        className,
      )}
    >
      {children}
    </div>
  );
}
