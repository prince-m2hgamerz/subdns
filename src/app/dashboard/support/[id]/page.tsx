"use client";

import * as React from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  ArrowLeft,
  Paperclip,
  Send,
  CheckCircle2,
  RotateCcw,
  ShieldCheck,
  User,
  AlertCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { ErrorState, LoadingState } from "@/components/ui/state";
import { toast } from "@/components/ui/use-toast";
import {
  TicketStatusBadge,
  TicketPriorityBadge,
  TicketCategoryBadge,
  AttachmentList,
  SelectedAttachmentChips,
  SUPPORT_ATTACHMENT_ACCEPT,
  validateAndAppendAttachments,
  type TicketAttachmentItem,
} from "@/components/support/ticket-badges";
import { cn } from "@/lib/utils";

interface TicketDetail {
  id: string;
  ticket_number: string;
  subject: string;
  category: string;
  priority: string;
  status: string;
  plan_at_creation?: string;
  created_at: string;
  updated_at: string;
  closed_at?: string | null;
}

interface TicketMessage {
  id: string;
  ticket_id: string;
  sender_role: string;
  sender_name?: string | null;
  message: string;
  is_internal?: boolean;
  created_at: string;
}

interface TicketAttachment extends TicketAttachmentItem {
  message_id?: string | null;
}

export default function DashboardSupportTicketDetailPage() {
  const params = useParams<{ id: string }>();
  const ticketId = params?.id || "";

  const [ticket, setTicket] = React.useState<TicketDetail | null>(null);
  const [messages, setMessages] = React.useState<TicketMessage[]>([]);
  const [attachments, setAttachments] = React.useState<TicketAttachment[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const [replyText, setReplyText] = React.useState("");
  const [replyFiles, setReplyFiles] = React.useState<File[]>([]);
  const [replyError, setReplyError] = React.useState<string | null>(null);
  const [sending, setSending] = React.useState(false);
  const [updatingStatus, setUpdatingStatus] = React.useState(false);

  const reloadThread = React.useCallback(async () => {
    if (!ticketId) return;
    const res = await fetch(`/api/support/tickets/${encodeURIComponent(ticketId)}`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Failed to load ticket");
    setTicket(data.ticket);
    setMessages(Array.isArray(data.messages) ? data.messages : []);
    setAttachments(Array.isArray(data.attachments) ? data.attachments : []);
  }, [ticketId]);

  React.useEffect(() => {
    if (!ticketId) return;
    let cancelled = false;

    fetch(`/api/support/tickets/${encodeURIComponent(ticketId)}`)
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Ticket not found");
        return data;
      })
      .then((data) => {
        if (cancelled) return;
        setTicket(data.ticket);
        setMessages(Array.isArray(data.messages) ? data.messages : []);
        setAttachments(Array.isArray(data.attachments) ? data.attachments : []);
        setError(null);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : "Failed to load ticket");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [ticketId]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = Array.from(e.target.files || []);
    e.target.value = "";
    if (selected.length === 0) return;

    const result = validateAndAppendAttachments(replyFiles, selected);
    setReplyFiles(result.files);
    setReplyError(result.error);
  };

  const handleSendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    setReplyError(null);

    if (replyText.trim().length < 2 && replyFiles.length === 0) {
      setReplyError("Write a reply message or attach a file.");
      return;
    }

    setSending(true);
    try {
      const formData = new FormData();
      formData.append("message", replyText.trim() || "(Attachment uploaded)");
      for (const file of replyFiles) {
        formData.append("attachments", file);
      }

      const res = await fetch(`/api/support/tickets/${encodeURIComponent(ticketId)}/messages`, {
        method: "POST",
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) {
        setReplyError(data.error || "Failed to send reply");
        return;
      }

      setReplyText("");
      setReplyFiles([]);
      await reloadThread();
      toast({
        title: "Reply sent",
        description: "Our support team has been notified.",
        variant: "success",
      });
    } catch {
      setReplyError("Network error while sending reply.");
    } finally {
      setSending(false);
    }
  };

  const handleToggleClosed = async () => {
    if (!ticket) return;
    const nextStatus = ticket.status === "CLOSED" ? "OPEN" : "CLOSED";
    setUpdatingStatus(true);
    try {
      const res = await fetch(`/api/support/tickets/${encodeURIComponent(ticketId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: nextStatus }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast({ title: "Update failed", description: data.error || "Could not update status", variant: "destructive" });
        return;
      }
      setTicket(data.ticket);
      toast({
        title: nextStatus === "CLOSED" ? "Ticket closed" : "Ticket reopened",
        description: nextStatus === "CLOSED" ? "Thank you for confirming resolution." : "Ticket is open again.",
        variant: "success",
      });
    } catch {
      toast({ title: "Network error", description: "Failed to update ticket status", variant: "destructive" });
    } finally {
      setUpdatingStatus(false);
    }
  };

  if (loading) {
    return <LoadingState label="Loading support conversation..." rows={5} />;
  }

  if (error || !ticket) {
    return (
      <ErrorState
        title="Ticket unavailable"
        description={error || "We could not find this support ticket."}
        action={
          <Link href="/dashboard/support">
            <Button variant="primary" size="sm">
              <ArrowLeft className="h-4 w-4" />
              Back to Support
            </Button>
          </Link>
        }
      />
    );
  }

  const orphanAttachments = attachments.filter(
    (att) => !att.message_id || !messages.some((m) => m.id === att.message_id),
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href="/dashboard/support"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Support Center
        </Link>

        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={updatingStatus}
          onClick={handleToggleClosed}
        >
          {ticket.status === "CLOSED" ? (
            <>
              <RotateCcw className="h-3.5 w-3.5" />
              Reopen Ticket
            </>
          ) : (
            <>
              <CheckCircle2 className="h-3.5 w-3.5" />
              Mark Resolved / Close
            </>
          )}
        </Button>
      </div>

      {/* Ticket Summary Header */}
      <Card className="bg-surface">
        <CardContent className="p-5 sm:p-6">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-xs font-medium text-muted-foreground">
              {ticket.ticket_number}
            </span>
            <TicketStatusBadge status={ticket.status} />
            <TicketPriorityBadge priority={ticket.priority} />
            <TicketCategoryBadge category={ticket.category} />
            {ticket.plan_at_creation && (
              <Badge variant="outline">{ticket.plan_at_creation} Plan</Badge>
            )}
          </div>
          <h1 className="mt-2.5 text-xl font-medium tracking-tight text-foreground sm:text-2xl">
            {ticket.subject}
          </h1>
          <p className="mt-1.5 text-xs text-muted-foreground">
            Opened {new Date(ticket.created_at).toLocaleString()} · Last updated{" "}
            {new Date(ticket.updated_at).toLocaleString()}
          </p>

          {orphanAttachments.length > 0 && (
            <div className="mt-4 border-t border-border pt-3">
              <p className="text-xs font-medium text-muted-foreground">Ticket Attachments</p>
              <AttachmentList attachments={orphanAttachments} />
            </div>
          )}
        </CardContent>
      </Card>

      {/* Conversation Timeline */}
      <div className="space-y-4">
        {messages.map((msg) => {
          const isStaff = msg.sender_role !== "USER";
          const msgAttachments = attachments.filter((a) => a.message_id === msg.id);

          return (
            <div
              key={msg.id}
              className={cn(
                "rounded-2xl border p-4 sm:p-5",
                isStaff
                  ? "border-accent/25 bg-info-muted/25"
                  : "border-border bg-card",
              )}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <div
                    className={cn(
                      "flex h-7 w-7 items-center justify-center rounded-full border text-xs",
                      isStaff
                        ? "border-accent/30 bg-background text-accent"
                        : "border-border bg-surface text-foreground",
                    )}
                  >
                    {isStaff ? <ShieldCheck className="h-3.5 w-3.5" /> : <User className="h-3.5 w-3.5" />}
                  </div>
                  <span className="text-sm font-medium text-foreground">
                    {isStaff ? msg.sender_name || "SubDNS Support" : msg.sender_name || "You"}
                  </span>
                  {isStaff && <Badge variant="info">Staff</Badge>}
                </div>
                <span className="text-xs text-muted-foreground">
                  {new Date(msg.created_at).toLocaleString()}
                </span>
              </div>

              <div className="mt-3 whitespace-pre-wrap text-sm leading-relaxed text-foreground">
                {msg.message}
              </div>

              <AttachmentList attachments={msgAttachments} />
            </div>
          );
        })}
      </div>

      {/* Reply Composer */}
      {ticket.status === "CLOSED" ? (
        <Card className="border-border bg-surface">
          <CardContent className="flex flex-col items-start justify-between gap-3 p-5 sm:flex-row sm:items-center">
            <div>
              <p className="text-sm font-medium text-foreground">This ticket is closed.</p>
              <p className="text-xs text-muted-foreground mt-0.5">
                Need follow-up assistance? Reopen this ticket to add another reply.
              </p>
            </div>
            <Button variant="primary" size="sm" disabled={updatingStatus} onClick={handleToggleClosed}>
              <RotateCcw className="h-3.5 w-3.5" />
              Reopen Ticket
            </Button>
          </CardContent>
        </Card>
      ) : (
        <Card className="bg-card">
          <CardContent className="p-5 sm:p-6">
            <form onSubmit={handleSendReply} className="space-y-4">
              <div>
                <label htmlFor="reply-message" className="text-sm font-medium text-foreground">
                  Add a reply
                </label>
                <textarea
                  id="reply-message"
                  rows={4}
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  placeholder="Write your response or provide additional DNS records..."
                  className="mt-2 flex w-full rounded-xl border border-border-strong bg-input px-3.5 py-2.5 text-sm text-foreground placeholder:text-subtle-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <label
                    htmlFor="reply-attachments"
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-border-strong bg-surface px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-secondary"
                  >
                    <Paperclip className="h-3.5 w-3.5" />
                    Attach files (max 3)
                  </label>
                  <input
                    id="reply-attachments"
                    type="file"
                    multiple
                    accept={SUPPORT_ATTACHMENT_ACCEPT}
                    onChange={handleFileChange}
                    className="sr-only"
                  />

                  <SelectedAttachmentChips
                    files={replyFiles}
                    onRemove={(idx) => setReplyFiles((prev) => prev.filter((_, i) => i !== idx))}
                  />
                </div>

                <Button type="submit" variant="primary" disabled={sending}>
                  <Send className="h-4 w-4" />
                  {sending ? "Sending..." : "Send Reply"}
                </Button>
              </div>

              {replyError && (
                <div className="flex items-start gap-2 rounded-xl border border-danger/25 bg-danger-muted/60 px-3.5 py-2 text-xs text-danger">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{replyError}</span>
                </div>
              )}
            </form>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
