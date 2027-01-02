"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DnsRecordFormModal } from "./dns-record-form-modal";

import type { DnsRecord } from "./types";

export function AddRecordForm({
  subdomainId,
  subdomainName,
  domain,
  existingRecords,
  onAdded,
}: {
  subdomainId: string;
  subdomainName: string;
  domain?: string;
  existingRecords?: DnsRecord[];
  onAdded: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [formKey, setFormKey] = useState(0);

  return (
    <div>
      <Button
        variant="primary"
        size="sm"
        onClick={() => {
          setFormKey((k) => k + 1);
          setOpen(true);
        }}
      >
        <Plus className="h-4 w-4" /> Add Record
      </Button>

      {open && (
        <DnsRecordFormModal
          key={formKey}
          mode="add"
          open={open}
          onOpenChange={setOpen}
          subdomainId={subdomainId}
          subdomainName={subdomainName}
          domain={domain}
          existingRecords={existingRecords}
          onSaved={onAdded}
        />
      )}
    </div>
  );
}
