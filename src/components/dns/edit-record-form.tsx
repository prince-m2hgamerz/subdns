"use client";

import { DnsRecordFormModal } from "./dns-record-form-modal";
import type { DnsRecord } from "./types";

interface Props {
  record: DnsRecord;
  subdomainName: string;
  domain?: string;
  onSaved: () => void;
  onCancel: () => void;
}

export function EditRecordForm({ record, subdomainName, domain, onSaved, onCancel }: Props) {
  return (
    <DnsRecordFormModal
      mode="edit"
      open
      onOpenChange={(open) => {
        if (!open) onCancel();
      }}
      subdomainName={subdomainName}
      domain={domain}
      record={record}
      onSaved={onSaved}
    />
  );
}
