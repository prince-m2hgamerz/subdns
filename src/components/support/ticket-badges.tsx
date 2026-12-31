"use client";

import * as React from "react";
import { Download, FileText, ImageIcon, Paperclip, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { SUPPORT_CATEGORY_LABELS, type SupportCategory } from "@/lib/support";

export const MAX_SUPPORT_FILES = 3;
export const MAX_SUPPORT_FILE_BYTES = 5 * 1024 * 1024;
export const SUPPORT_ATTACHMENT_ACCEPT =
  ".png,.jpg,.jpeg,.webp,.gif,.pdf,.txt,image/png,image/jpeg,image/webp,image/gif,application/pdf,text/plain";
const ALLOWED_SUPPORT_MIME = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
  "application/pdf",
  "text/plain",
]);

export function validateAndAppendAttachments(
  current: File[],
  incoming: File[],
): { files: File[]; error: string | null } {
  const next = [...current];
  let error: string | null = null;
  for (const file of incoming) {
    if (next.length >= MAX_SUPPORT_FILES) {
      error = `You can attach up to ${MAX_SUPPORT_FILES} files per message.`;
      break;
    }
    if (!ALLOWED_SUPPORT_MIME.has(file.type)) {
      error = `Unsupported file type: ${file.name}. Allowed: PNG, JPEG, WebP, GIF, PDF, TXT.`;
      continue;
    }
    if (file.size > MAX_SUPPORT_FILE_BYTES) {
      error = `File "${file.name}" exceeds the 5 MB limit.`;
      continue;
    }
    next.push(file);
  }
  return { files: next, error };
}

export const STATUS_LABEL_MAP: Record<string, { label: string; variant: "info" | "warning" | "primary" | "success" | "default" }> = {
  OPEN: { label: "Open", variant: "info" },
  IN_PROGRESS: { label: "In Progress", variant: "primary" },
  WAITING_ON_USER: { label: "Waiting on User", variant: "warning" },
  RESOLVED: { label: "Resolved", variant: "success" },
  CLOSED: { label: "Closed", variant: "default" },
};

export const PRIORITY_LABEL_MAP: Record<string, { label: string; variant: "default" | "info" | "warning" | "destructive" }> = {
  LOW: { label: "Low", variant: "default" },
  NORMAL: { label: "Normal", variant: "info" },
  HIGH: { label: "High", variant: "warning" },
  URGENT: { label: "Urgent", variant: "destructive" },
};

export function getCategoryLabel(category: string): string {
  return SUPPORT_CATEGORY_LABELS[category as SupportCategory] || category;
}

export function TicketStatusBadge({ status }: { status: string }) {
  const meta = STATUS_LABEL_MAP[status] || { label: status, variant: "default" as const };
  return <Badge variant={meta.variant}>{meta.label}</Badge>;
}

export function TicketPriorityBadge({ priority }: { priority: string }) {
  const meta = PRIORITY_LABEL_MAP[priority] || { label: priority, variant: "default" as const };
  return <Badge variant={meta.variant}>{meta.label}</Badge>;
}

export function TicketCategoryBadge({ category }: { category: string }) {
  return <Badge variant="outline">{getCategoryLabel(category)}</Badge>;
}

export interface TicketAttachmentItem {
  id: string;
  file_name: string;
  mime_type: string;
  size_bytes: number;
  downloadUrl?: string;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function SelectedAttachmentChips({
  files,
  onRemove,
}: {
  files: File[];
  onRemove: (index: number) => void;
}) {
  if (files.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-2">
      {files.map((file, idx) => (
        <span
          key={`${file.name}-${idx}`}
          className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-surface px-2.5 py-1 text-xs"
        >
          <Paperclip className="h-3 w-3 shrink-0 text-muted-foreground" />
          <span className="max-w-40 truncate font-medium">{file.name}</span>
          <span className="text-muted-foreground shrink-0">({formatBytes(file.size)})</span>
          <button
            type="button"
            onClick={() => onRemove(idx)}
            className="rounded-full p-0.5 text-muted-foreground hover:bg-secondary hover:text-foreground cursor-pointer"
            aria-label={`Remove ${file.name}`}
          >
            <X className="h-3 w-3" />
          </button>
        </span>
      ))}
    </div>
  );
}

export function AttachmentList({ attachments }: { attachments: TicketAttachmentItem[] }) {
  if (!attachments || attachments.length === 0) return null;

  return (
    <div className="mt-3 space-y-2">
      <div className="flex flex-wrap gap-2">
        {attachments.map((att) => {
          const href = att.downloadUrl || `/api/support/attachments/${att.id}`;
          const isImage = att.mime_type.startsWith("image/");
          return (
            <div
              key={att.id}
              className="group flex max-w-full flex-col gap-2 rounded-xl border border-border bg-surface-subtle p-2.5 text-xs"
            >
              {isImage && (
                <a
                  href={`${href}?inline=1`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="block overflow-hidden rounded-lg border border-border bg-background"
                >
                  {/* Authenticated same-origin attachment preview */}
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={`${href}?inline=1`}
                    alt={att.file_name}
                    className="max-h-40 w-auto max-w-60 object-contain"
                    loading="lazy"
                  />
                </a>
              )}
              <div className="flex items-center gap-2">
                {isImage ? (
                  <ImageIcon className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                ) : att.mime_type === "application/pdf" ? (
                  <FileText className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                ) : (
                  <Paperclip className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                )}
                <span className="truncate max-w-44 font-medium text-foreground" title={att.file_name}>
                  {att.file_name}
                </span>
                <span className="text-muted-foreground shrink-0">({formatBytes(att.size_bytes)})</span>
                <a
                  href={href}
                  download={att.file_name}
                  className="ml-auto inline-flex items-center gap-1 rounded-lg border border-border bg-background px-2 py-1 font-medium text-foreground transition-colors hover:bg-secondary"
                >
                  <Download className="h-3 w-3" />
                  Save
                </a>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
