"use client";

import * as React from "react";
import Link from "next/link";
import {
  LifeBuoy,
  Search,
  RefreshCw,
  Paperclip,
  Send,
  ShieldCheck,
  User,
  Lock,
  Mail,
  AlertCircle,
  Inbox,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/state";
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
import { SUPPORT_CATEGORY_LABELS, type SupportCategory } from "@/lib/support";
import { cn } from "@/lib/utils";

interface AdminTicketRow {
  id: string;
  ticket_number: string;
  user_id: string;
  user_name?: string | null;
  user_email?: string | null;
  subject: string;
  category: string;
  priority: string;
  status: string;
  plan_at_creation?: string | null;
  created_at: string;
  updated_at: string;
}

interface AdminCounts {
  total: number;
  open: number;
  inProgress: number;
  waitingOnUser: number;
  resolved: number;
  priority?: number;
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

const ALL_STATUSES = ["OPEN", "IN_PROGRESS", "WAITING_ON_USER", "RESOLVED", "CLOSED"] as const;
const ALL_PRIORITIES = ["LOW", "NORMAL", "HIGH", "URGENT"] as const;

export default function AdminSupportPage() {
  const [tickets, setTickets] = React.useState<AdminTicketRow[]>([]);
  const [counts, setCounts] = React.useState<AdminCounts>({
    total: 0,
    open: 0,
    inProgress: 0,
    waitingOnUser: 0,
    resolved: 0,
    priority: 0,
  });
  const [loadingList, setLoadingList] = React.useState(true);
  const [listError, setListError] = React.useState<string | null>(null);

  const [statusFilter, setStatusFilter] = React.useState<string>("ALL");
  const [categoryFilter, setCategoryFilter] = React.useState<string>("ALL");
  const [priorityFilter, setPriorityFilter] = React.useState<string>("ALL");
  const [searchQuery, setSearchQuery] = React.useState<string>("");

  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const [activeTicket, setActiveTicket] = React.useState<AdminTicketRow | null>(null);
  const [messages, setMessages] = React.useState<TicketMessage[]>([]);
  const [attachments, setAttachments] = React.useState<TicketAttachment[]>([]);
  const [loadingDetail, setLoadingDetail] = React.useState(false);

  const [replyText, setReplyText] = React.useState("");
  const [isInternal, setIsInternal] = React.useState(false);
  const [nextReplyStatus, setNextReplyStatus] = React.useState<string>("WAITING_ON_USER");
  const [replyFiles, setReplyFiles] = React.useState<File[]>([]);
  const [replyError, setReplyError] = React.useState<string | null>(null);
  const [sendingReply, setSendingReply] = React.useState(false);
  const [updatingMeta, setUpdatingMeta] = React.useState(false);

  const buildListUrl = React.useCallback(() => {
    const params = new URLSearchParams({ scope: "admin" });
    if (statusFilter !== "ALL") params.set("status", statusFilter);
    if (categoryFilter !== "ALL") params.set("category", categoryFilter);
    if (priorityFilter !== "ALL") params.set("priority", priorityFilter);
    if (searchQuery.trim()) params.set("q", searchQuery.trim());
    return `/api/support/tickets?${params.toString()}`;
  }, [statusFilter, categoryFilter, priorityFilter, searchQuery]);

  const loadTicketDetail = React.useCallback(async (id: string) => {
    setSelectedId(id);
    setLoadingDetail(true);
    try {
      const res = await fetch(`/api/support/tickets/${encodeURIComponent(id)}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to load ticket");
      setActiveTicket(data.ticket);
      setMessages(Array.isArray(data.messages) ? data.messages : []);
      setAttachments(Array.isArray(data.attachments) ? data.attachments : []);
    } catch (err) {
      toast({
        title: "Unable to open ticket",
        description: err instanceof Error ? err.message : "Error loading ticket details",
        variant: "destructive",
      });
    } finally {
      setLoadingDetail(false);
    }
  }, []);

  const refreshList = React.useCallback(async () => {
    setLoadingList(true);
    try {
      const res = await fetch(buildListUrl());
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to load support tickets");
      const rows: AdminTicketRow[] = Array.isArray(data.tickets) ? data.tickets : [];
      setTickets(rows);
      if (data.counts) setCounts(data.counts);
      setListError(null);
      if (rows.length > 0 && !selectedId) {
        await loadTicketDetail(rows[0].id);
      }
    } catch (err) {
      setListError(err instanceof Error ? err.message : "Failed to load support tickets");
    } finally {
      setLoadingList(false);
    }
  }, [buildListUrl, loadTicketDetail, selectedId]);

  React.useEffect(() => {
    let cancelled = false;
    const url = buildListUrl();

    fetch(url)
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Failed to load support tickets");
        return data;
      })
      .then((data) => {
        if (cancelled) return;
        const rows: AdminTicketRow[] = Array.isArray(data.tickets) ? data.tickets : [];
        setTickets(rows);
        if (data.counts) setCounts(data.counts);
        setListError(null);
        setSelectedId((prev) => prev ?? rows[0]?.id ?? null);
      })
      .catch((err) => {
        if (cancelled) return;
        setListError(err instanceof Error ? err.message : "Failed to load support queue");
      })
      .finally(() => {
        if (!cancelled) setLoadingList(false);
      });

    return () => {
      cancelled = true;
    };
  }, [buildListUrl]);

  React.useEffect(() => {
    if (!selectedId) return;
    let cancelled = false;

    fetch(`/api/support/tickets/${encodeURIComponent(selectedId)}`)
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Failed to load ticket detail");
        return data;
      })
      .then((data) => {
        if (cancelled) return;
        setActiveTicket(data.ticket);
        setMessages(Array.isArray(data.messages) ? data.messages : []);
        setAttachments(Array.isArray(data.attachments) ? data.attachments : []);
      })
      .catch(() => {
        if (cancelled) return;
      });

    return () => {
      cancelled = true;
    };
  }, [selectedId]);

  const handleMetaUpdate = async (patch: { status?: string; priority?: string; category?: string }) => {
    if (!activeTicket) return;
    setUpdatingMeta(true);
    try {
      const res = await fetch(`/api/support/tickets/${encodeURIComponent(activeTicket.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      const data = await res.json();
      if (!res.ok) {
        toast({ title: "Update failed", description: data.error || "Could not update ticket", variant: "destructive" });
        return;
      }
      setActiveTicket((prev) => (prev ? { ...prev, ...data.ticket } : data.ticket));
      setTickets((prev) =>
        prev.map((row) => (row.id === activeTicket.id ? { ...row, ...data.ticket } : row)),
      );
      toast({ title: "Ticket updated", description: "Changes saved.", variant: "success" });
      await refreshList();
    } catch {
      toast({ title: "Network error", description: "Failed to save ticket changes", variant: "destructive" });
    } finally {
      setUpdatingMeta(false);
    }
  };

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
    if (!activeTicket) return;
    setReplyError(null);

    if (replyText.trim().length < 2 && replyFiles.length === 0) {
      setReplyError("Enter a reply message or attach a file.");
      return;
    }

    setSendingReply(true);
    try {
      const formData = new FormData();
      formData.append("message", replyText.trim() || "(Attachment uploaded)");
      formData.append("isInternal", isInternal ? "true" : "false");
      if (!isInternal && nextReplyStatus && nextReplyStatus !== "KEEP") {
        formData.append("status", nextReplyStatus);
      }
      for (const file of replyFiles) {
        formData.append("attachments", file);
      }

      const res = await fetch(`/api/support/tickets/${encodeURIComponent(activeTicket.id)}/messages`, {
        method: "POST",
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) {
        setReplyError(data.error || "Failed to post message");
        return;
      }

      setReplyText("");
      setReplyFiles([]);
      await Promise.all([loadTicketDetail(activeTicket.id), refreshList()]);
      toast({
        title: isInternal ? "Internal note added" : "Reply sent",
        description: isInternal
          ? "Saved privately for staff only."
          : "Customer notified via email.",
        variant: "success",
      });
    } catch {
      setReplyError("Network error while sending reply.");
    } finally {
      setSendingReply(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <LifeBuoy className="h-5 w-5 text-accent" />
            <h1 className="text-2xl font-medium tracking-tight text-foreground sm:text-3xl">
              Support Desk
            </h1>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            Manage customer tickets, SLA priority queues, attachments, and internal staff notes.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link href="/admin/contact">
            <Button variant="outline" size="sm">
              <Mail className="h-4 w-4" />
              Contact Inbox
            </Button>
          </Link>
          <Button variant="primary" size="sm" onClick={() => refreshList()}>
            <RefreshCw className="h-4 w-4" />
            Refresh
          </Button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <Card className="bg-surface">
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground">Total</p>
            <p className="mt-1 text-2xl font-medium text-foreground">{counts.total}</p>
          </CardContent>
        </Card>
        <Card className="bg-surface">
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground">Open</p>
            <p className="mt-1 text-2xl font-medium text-info">{counts.open}</p>
          </CardContent>
        </Card>
        <Card className="bg-surface">
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground">In Progress</p>
            <p className="mt-1 text-2xl font-medium text-foreground">{counts.inProgress}</p>
          </CardContent>
        </Card>
        <Card className="bg-surface">
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground">Waiting User</p>
            <p className="mt-1 text-2xl font-medium text-warning">{counts.waitingOnUser}</p>
          </CardContent>
        </Card>
        <Card className="bg-surface">
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground">Resolved</p>
            <p className="mt-1 text-2xl font-medium text-success">{counts.resolved}</p>
          </CardContent>
        </Card>
        <Card className="bg-surface">
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground">High / Urgent</p>
            <p className="mt-1 text-2xl font-medium text-danger">{counts.priority ?? 0}</p>
          </CardContent>
        </Card>
      </div>

      {/* Filters */}
      <Card className="bg-card">
        <CardContent className="flex flex-col gap-3 p-4 lg:flex-row lg:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search ticket #, subject, user email..."
              className="pl-9"
            />
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 lg:w-auto">
            <select
              aria-label="Filter by status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="h-10 rounded-xl border border-border-strong bg-input px-3 text-xs font-medium text-foreground"
            >
              <option value="ALL">All Statuses</option>
              {ALL_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s.replace(/_/g, " ")}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by category"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="h-10 rounded-xl border border-border-strong bg-input px-3 text-xs font-medium text-foreground"
            >
              <option value="ALL">All Categories</option>
              {(Object.entries(SUPPORT_CATEGORY_LABELS) as [SupportCategory, string][]).map(
                ([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ),
              )}
            </select>

            <select
              aria-label="Filter by priority"
              value={priorityFilter}
              onChange={(e) => setPriorityFilter(e.target.value)}
              className="h-10 rounded-xl border border-border-strong bg-input px-3 text-xs font-medium text-foreground"
            >
              <option value="ALL">All Priorities</option>
              {ALL_PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </div>
        </CardContent>
      </Card>

      {/* Split Workspace */}
      {loadingList ? (
        <LoadingState label="Loading support tickets..." rows={5} />
      ) : listError ? (
        <ErrorState
          title="Failed to load support queue"
          description={listError}
          action={
            <Button variant="primary" size="sm" onClick={() => refreshList()}>
              Retry
            </Button>
          }
        />
      ) : tickets.length === 0 ? (
        <EmptyState
          icon={Inbox}
          title="No support tickets found"
          description="No tickets match your current filter selection."
        />
      ) : (
        <div className="grid gap-5 lg:grid-cols-12 lg:items-start">
          {/* Left Ticket Queue */}
          <div className="space-y-2.5 lg:col-span-5 lg:max-h-[75vh] lg:overflow-y-auto lg:pr-1">
            {tickets.map((row) => {
              const selected = row.id === selectedId;
              return (
                <button
                  key={row.id}
                  type="button"
                  onClick={() => loadTicketDetail(row.id)}
                  className={cn(
                    "w-full rounded-2xl border p-4 text-left transition-all cursor-pointer",
                    selected
                      ? "border-primary bg-surface shadow-xs"
                      : "border-border bg-card hover:border-border-strong hover:bg-surface-subtle/50",
                  )}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-xs font-medium text-muted-foreground">
                      {row.ticket_number}
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <TicketStatusBadge status={row.status} />
                      <TicketPriorityBadge priority={row.priority} />
                    </div>
                  </div>
                  <p className="mt-1.5 line-clamp-1 text-sm font-medium text-foreground">
                    {row.subject}
                  </p>
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                    <span className="truncate max-w-52">
                      {row.user_name || row.user_email || "Customer"}
                      {row.plan_at_creation ? ` · ${row.plan_at_creation}` : ""}
                    </span>
                    <span>{new Date(row.updated_at).toLocaleDateString()}</span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Right Ticket Detail */}
          <div className="lg:col-span-7">
            {loadingDetail ? (
              <LoadingState label="Loading conversation..." rows={4} />
            ) : !selectedId || !activeTicket ? (
              <EmptyState
                icon={LifeBuoy}
                title="Select a ticket"
                description="Choose a ticket from the queue to review messages and reply."
              />
            ) : (
              <Card className="bg-card">
                <CardContent className="space-y-5 p-5 sm:p-6">
                  {/* Meta Header & Quick Controls */}
                  <div className="space-y-3 border-b border-border pb-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-medium text-muted-foreground">
                        {activeTicket.ticket_number}
                      </span>
                      <TicketStatusBadge status={activeTicket.status} />
                      <TicketPriorityBadge priority={activeTicket.priority} />
                      <TicketCategoryBadge category={activeTicket.category} />
                      {activeTicket.plan_at_creation && (
                        <Badge variant="outline">{activeTicket.plan_at_creation}</Badge>
                      )}
                    </div>

                    <h2 className="text-lg font-medium text-foreground sm:text-xl">
                      {activeTicket.subject}
                    </h2>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                      <span>
                        Requester:{" "}
                        <strong className="font-medium text-foreground">
                          {activeTicket.user_name || "Unknown"}
                        </strong>{" "}
                        {activeTicket.user_email ? `(${activeTicket.user_email})` : ""}
                      </span>
                      <span>Created {new Date(activeTicket.created_at).toLocaleString()}</span>
                    </div>

                    <div className="grid grid-cols-1 gap-2 pt-2 sm:grid-cols-3">
                      <select
                        aria-label="Ticket Status"
                        disabled={updatingMeta}
                        value={activeTicket.status}
                        onChange={(e) => handleMetaUpdate({ status: e.target.value })}
                        className="h-9 rounded-xl border border-border-strong bg-surface px-3 text-xs font-medium text-foreground"
                      >
                        {ALL_STATUSES.map((s) => (
                          <option key={s} value={s}>
                            Status: {s.replace(/_/g, " ")}
                          </option>
                        ))}
                      </select>

                      <select
                        aria-label="Ticket Priority"
                        disabled={updatingMeta}
                        value={activeTicket.priority}
                        onChange={(e) => handleMetaUpdate({ priority: e.target.value })}
                        className="h-9 rounded-xl border border-border-strong bg-surface px-3 text-xs font-medium text-foreground"
                      >
                        {ALL_PRIORITIES.map((p) => (
                          <option key={p} value={p}>
                            Priority: {p}
                          </option>
                        ))}
                      </select>

                      <select
                        aria-label="Ticket Category"
                        disabled={updatingMeta}
                        value={activeTicket.category}
                        onChange={(e) => handleMetaUpdate({ category: e.target.value })}
                        className="h-9 rounded-xl border border-border-strong bg-surface px-3 text-xs font-medium text-foreground"
                      >
                        {(Object.entries(SUPPORT_CATEGORY_LABELS) as [SupportCategory, string][]).map(
                          ([key, label]) => (
                            <option key={key} value={key}>
                              Category: {label}
                            </option>
                          ),
                        )}
                      </select>
                    </div>
                  </div>

                  {/* Conversation Messages */}
                  <div className="space-y-3 max-h-[50vh] overflow-y-auto pr-1">
                    {messages.map((msg) => {
                      const isStaff = msg.sender_role !== "USER";
                      const msgAttachments = attachments.filter((a) => a.message_id === msg.id);

                      return (
                        <div
                          key={msg.id}
                          className={cn(
                            "rounded-2xl border p-4",
                            msg.is_internal
                              ? "border-warning/35 bg-warning-muted/40"
                              : isStaff
                                ? "border-accent/25 bg-info-muted/25"
                                : "border-border bg-surface",
                          )}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <div className="flex h-6 w-6 items-center justify-center rounded-full border border-border bg-background text-xs">
                                {msg.is_internal ? (
                                  <Lock className="h-3 w-3 text-warning" />
                                ) : isStaff ? (
                                  <ShieldCheck className="h-3 w-3 text-accent" />
                                ) : (
                                  <User className="h-3 w-3 text-foreground" />
                                )}
                              </div>
                              <span className="text-xs font-medium text-foreground">
                                {msg.sender_name || (isStaff ? "Staff" : "Customer")}
                              </span>
                              {msg.is_internal ? (
                                <Badge variant="warning">Internal Note</Badge>
                              ) : isStaff ? (
                                <Badge variant="info">Staff Reply</Badge>
                              ) : null}
                            </div>
                            <span className="text-[11px] text-muted-foreground">
                              {new Date(msg.created_at).toLocaleString()}
                            </span>
                          </div>

                          <p className="mt-2.5 whitespace-pre-wrap text-sm leading-relaxed text-foreground">
                            {msg.message}
                          </p>

                          <AttachmentList attachments={msgAttachments} />
                        </div>
                      );
                    })}
                  </div>

                  {/* Admin Reply Box */}
                  <form onSubmit={handleSendReply} className="space-y-3 border-t border-border pt-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setIsInternal(false)}
                          className={cn(
                            "rounded-full px-3 py-1 text-xs font-medium transition-colors cursor-pointer",
                            !isInternal
                              ? "bg-primary text-primary-foreground"
                              : "border border-border bg-surface text-muted-foreground hover:text-foreground",
                          )}
                        >
                          Public Reply (Emails User)
                        </button>
                        <button
                          type="button"
                          onClick={() => setIsInternal(true)}
                          className={cn(
                            "inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-medium transition-colors cursor-pointer",
                            isInternal
                              ? "bg-warning text-primary-foreground"
                              : "border border-border bg-surface text-muted-foreground hover:text-foreground",
                          )}
                        >
                          <Lock className="h-3 w-3" />
                          Internal Note
                        </button>
                      </div>

                      {!isInternal && (
                        <select
                          aria-label="Update status after reply"
                          value={nextReplyStatus}
                          onChange={(e) => setNextReplyStatus(e.target.value)}
                          className="h-8 rounded-full border border-border-strong bg-surface px-3 text-xs font-medium text-foreground"
                        >
                          <option value="WAITING_ON_USER">Set: Waiting on User</option>
                          <option value="IN_PROGRESS">Set: In Progress</option>
                          <option value="RESOLVED">Set: Resolved</option>
                          <option value="KEEP">Keep Current Status</option>
                        </select>
                      )}
                    </div>

                    <textarea
                      rows={4}
                      value={replyText}
                      onChange={(e) => setReplyText(e.target.value)}
                      placeholder={
                        isInternal
                          ? "Write a private internal note visible only to admins..."
                          : "Write your reply to the customer..."
                      }
                      className={cn(
                        "flex w-full rounded-xl border px-3.5 py-2.5 text-sm text-foreground placeholder:text-subtle-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        isInternal
                          ? "border-warning/40 bg-warning-muted/20"
                          : "border-border-strong bg-input",
                      )}
                    />

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <label
                          htmlFor="admin-reply-attachments"
                          className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-border-strong bg-surface px-3 py-1.5 text-xs font-medium text-foreground hover:bg-secondary"
                        >
                          <Paperclip className="h-3.5 w-3.5" />
                          Attach files
                        </label>
                        <input
                          id="admin-reply-attachments"
                          type="file"
                          multiple
                          accept={SUPPORT_ATTACHMENT_ACCEPT}
                          onChange={handleFileChange}
                          className="sr-only"
                        />
                        <SelectedAttachmentChips
                          files={replyFiles}
                          onRemove={(idx) =>
                            setReplyFiles((prev) => prev.filter((_, i) => i !== idx))
                          }
                        />
                      </div>

                      <Button type="submit" variant="primary" size="sm" disabled={sendingReply}>
                        <Send className="h-3.5 w-3.5" />
                        {sendingReply
                          ? "Posting..."
                          : isInternal
                            ? "Save Internal Note"
                            : "Send Reply"}
                      </Button>
                    </div>

                    {replyError && (
                      <div className="flex items-start gap-2 rounded-xl border border-danger/25 bg-danger-muted/60 px-3 py-2 text-xs text-danger">
                        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                        <span>{replyError}</span>
                      </div>
                    )}
                  </form>
                </CardContent>
              </Card>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
