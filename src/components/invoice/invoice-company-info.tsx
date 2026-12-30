interface InvoiceCompanyInfoProps {
  name: string;
  email: string;
  label?: string;
}

export function InvoiceCompanyInfo({
  name,
  email,
  label = "FROM",
}: InvoiceCompanyInfoProps) {
  return (
    <div className="space-y-1.5">
      <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground print:text-gray-600">
        {label}
      </p>
      <p className="text-sm font-medium text-foreground print:text-gray-900">
        {name}
      </p>
      <p className="text-xs text-muted-foreground print:text-gray-500">
        {email}
      </p>
    </div>
  );
}
