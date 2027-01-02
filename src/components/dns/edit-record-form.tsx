"use client";

import { DnsRecordFormModal } from "./dns-record-form-modal";
import type { DnsRecord } from "./types";

interface Props {
  record: DnsRecord;
  subdomainName: string;
  domain?: string;
  existingRecords?: DnsRecord[];
  onSaved: () => void;
  onCancel: () => void;
}

export function EditRecordForm({ record, subdomainName, domain, existingRecords, onSaved, onCancel }: Props) {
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
      existingRecords={existingRecords}
      onSaved={onSaved}
    />
  );
}
