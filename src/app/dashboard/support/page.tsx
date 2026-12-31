"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  LifeBuoy,
  Plus,
  Search,
  Paperclip,
  X,
  MessageSquare,
  Clock,
  Sparkles,
  Send,
  ArrowRight,
  AlertCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/state";
import { toast } from "@/components/ui/use-toast";
import {
  TicketStatusBadge,
  TicketPriorityBadge,
  TicketCategoryBadge,
  SelectedAttachmentChips,
  SUPPORT_ATTACHMENT_ACCEPT,
  validateAndAppendAttachments,
} from "@/components/support/ticket-badges";
import { FaqBrowser } from "@/components/support/faq-browser";
import { SUPPORT_CATEGORY_LABELS, type SupportCategory } from "@/lib/support";
import { cn } from "@/lib/utils";

interface SupportTicketRow {
  id: string;
  ticket_number: string;
  subject: string;
  category: string;
  priority: string;
  status: string;
  plan_at_creation?: string;
  created_at: string;
  updated_at: string;
  last_reply_at?: string | null;
}

interface TicketCounts {
  total: number;
  open: number;
  inProgress: number;
  waitingOnUser: number;
  resolved: number;
}

export default function DashboardSupportPage() {
  const router = useRouter();
  const [tickets, setTickets] = React.useState<SupportTicketRow[]>([]);
  const [counts, setCounts] = React.useState<TicketCounts>({
    total: 0,
    open: 0,
    inProgress: 0,
    waitingOnUser: 0,
    resolved: 0,
  });
  const [activePlan, setActivePlan] = React.useState<string>("BRONZE");
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const [activeTab, setActiveTab] = React.useState<"tickets" | "faqs">("tickets");
  const [statusFilter, setStatusFilter] = React.useState<string>("ALL");
  const [searchQuery, setSearchQuery] = React.useState<string>("");

  const [composerOpen, setComposerOpen] = React.useState(false);
  const [subject, setSubject] = React.useState("");
  const [category, setCategory] = React.useState<SupportCategory>("GENERAL");
  const [priority, setPriority] = React.useState<string>("NORMAL");
  const [message, setMessage] = React.useState("");
  const [files, setFiles] = React.useState<File[]>([]);
  const [formError, setFormError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  React.useEffect(() => {
    let cancelled = false;

    Promise.all([
      fetch("/api/support/tickets").then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Failed to load tickets");
        return data;
      }),
      fetch("/api/billing/status")
        .then((res) => (res.ok ? res.json() : null))
        .catch(() => null),
    ])
      .then(([ticketData, billingData]) => {
        if (cancelled) return;
        setTickets(Array.isArray(ticketData.tickets) ? ticketData.tickets : []);
        if (ticketData.counts) setCounts(ticketData.counts);
        if (billingData?.effectivePlan) setActivePlan(billingData.effectivePlan);
        setError(null);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : "Failed to load support center");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = Array.from(e.target.files || []);
    e.target.value = "";
    if (selected.length === 0) return;

    const result = validateAndAppendAttachments(files, selected);
    setFiles(result.files);
    setFormError(result.error);
  };

  const removeFile = (index: number) => {
    setFiles((prev) => prev.filter((_, idx) => idx !== index));
  };

  const handleCreateTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (subject.trim().length < 3) {
      setFormError("Please enter a concise subject (at least 3 characters).");
      return;
    }
    if (message.trim().length < 10) {
      setFormError("Please include a detailed description (at least 10 characters).");
      return;
    }

    setSubmitting(true);
    try {
      const formData = new FormData();
      formData.append("subject", subject.trim());
      formData.append("category", category);
      formData.append("priority", priority);
      formData.append("message", message.trim());
      for (const file of files) {
        formData.append("attachments", file);
      }

      const res = await fetch("/api/support/tickets", {
        method: "POST",
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) {
        setFormError(data.error || "Unable to create ticket");
        return;
      }

      toast({
        title: `Ticket ${data.ticket.ticket_number} created`,
        description: "Confirmation sent to your email. Redirecting to ticket thread...",
        variant: "success",
      });
      router.push(`/dashboard/support/${data.ticket.id}`);
    } catch {
      setFormError("Network error while creating ticket. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  const filteredTickets = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return tickets.filter((ticket) => {
      if (statusFilter === "OPEN_GROUP") {
        if (ticket.status === "RESOLVED" || ticket.status === "CLOSED") return false;
      } else if (statusFilter === "RESOLVED_GROUP") {
        if (ticket.status !== "RESOLVED" && ticket.status !== "CLOSED") return false;
      } else if (statusFilter !== "ALL" && ticket.status !== statusFilter) {
        return false;
      }

      if (!q) return true;
      return (
        ticket.subject.toLowerCase().includes(q) ||
        ticket.ticket_number.toLowerCase().includes(q) ||
        ticket.category.toLowerCase().includes(q)
      );
    });
  }, [tickets, statusFilter, searchQuery]);

  const isGold = activePlan === "GOLD";

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-medium tracking-tight text-foreground sm:text-3xl">
              Support Center
            </h1>
            {isGold ? (
              <Badge variant="primary" className="gap-1">
                <Sparkles className="h-3 w-3" />
                Gold Priority Queue
              </Badge>
            ) : (
              <Badge variant="outline">{activePlan} Support</Badge>
            )}
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            Track support conversations, upload diagnostics, or browse troubleshooting FAQs.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant={composerOpen ? "outline" : "primary"}
            onClick={() => {
              setComposerOpen((prev) => !prev);
              setActiveTab("tickets");
            }}
          >
            {composerOpen ? (
              <>
                <X className="h-4 w-4" />
                Cancel
              </>
            ) : (
              <>
                <Plus className="h-4 w-4" />
                New Support Ticket
              </>
            )}
          </Button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Card className="bg-surface">
          <CardContent className="p-4">
            <p className="text-xs font-medium text-muted-foreground">Total Tickets</p>
            <p className="mt-1 text-2xl font-medium text-foreground">{counts.total}</p>
          </CardContent>
        </Card>
        <Card className="bg-surface">
          <CardContent className="p-4">
            <p className="text-xs font-medium text-muted-foreground">Open & Active</p>
            <p className="mt-1 text-2xl font-medium text-foreground">
              {counts.open + counts.inProgress}
            </p>
          </CardContent>
        </Card>
        <Card className="bg-surface">
          <CardContent className="p-4">
            <p className="text-xs font-medium text-muted-foreground">Waiting on You</p>
            <p className="mt-1 text-2xl font-medium text-warning">{counts.waitingOnUser}</p>
          </CardContent>
        </Card>
        <Card className="bg-surface">
          <CardContent className="p-4">
            <p className="text-xs font-medium text-muted-foreground">Resolved</p>
            <p className="mt-1 text-2xl font-medium text-success">{counts.resolved}</p>
          </CardContent>
        </Card>
      </div>

      {/* Create Ticket Form */}
      {composerOpen && (
        <Card className="border-border-strong bg-card">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <LifeBuoy className="h-5 w-5 text-accent" />
              Create Support Ticket
            </CardTitle>
            <CardDescription>
              Include affected subdomains, DNS record values, or error screenshots so we can help quickly.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreateTicket} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="ticket-subject">Subject</Label>
                  <Input
                    id="ticket-subject"
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    placeholder="e.g., TXT verification pending on app.m2hio.in"
                    maxLength={160}
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="ticket-category">Category</Label>
                  <select
                    id="ticket-category"
                    value={category}
                    onChange={(e) => setCategory(e.target.value as SupportCategory)}
                    className="flex h-10 w-full rounded-xl border border-border-strong bg-input px-3.5 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {(Object.entries(SUPPORT_CATEGORY_LABELS) as [SupportCategory, string][]).map(
                      ([key, label]) => (
                        <option key={key} value={key}>
                          {label}
                        </option>
                      ),
                    )}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="ticket-priority">Priority</Label>
                  <select
                    id="ticket-priority"
                    value={priority}
                    onChange={(e) => setPriority(e.target.value)}
                    className="flex h-10 w-full rounded-xl border border-border-strong bg-input px-3.5 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <option value="LOW">Low — General question</option>
                    <option value="NORMAL">Normal — Standard issue</option>
                    <option value="HIGH" disabled={!isGold}>
                      High {isGold ? "— Expedited (Gold)" : "— Gold Plan Only"}
                    </option>
                    <option value="URGENT" disabled={!isGold}>
                      Urgent {isGold ? "— Production Impact (Gold)" : "— Gold Plan Only"}
                    </option>
                  </select>
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="ticket-message">Details</Label>
                <textarea
                  id="ticket-message"
                  rows={5}
                  required
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="Describe the issue, expected vs actual behavior, and any order ID or hostname..."
                  className="flex w-full rounded-xl border border-border-strong bg-input px-3.5 py-2.5 text-sm text-foreground placeholder:text-subtle-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
              </div>

              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Label htmlFor="ticket-attachments">
                    Attachments <span className="font-normal text-muted-foreground">(Optional, max 3 files, 5 MB each)</span>
                  </Label>
                  <label
                    htmlFor="ticket-attachments"
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-border-strong bg-surface px-3 py-1 text-xs font-medium text-foreground transition-colors hover:bg-secondary"
                  >
                    <Paperclip className="h-3.5 w-3.5" />
                    Attach files
                  </label>
                  <input
                    id="ticket-attachments"
                    type="file"
                    multiple
                    accept={SUPPORT_ATTACHMENT_ACCEPT}
                    onChange={handleFileChange}
                    className="sr-only"
                  />
                </div>

                <SelectedAttachmentChips files={files} onRemove={removeFile} />
              </div>

              {formError && (
                <div className="flex items-start gap-2 rounded-xl border border-danger/25 bg-danger-muted/60 px-3.5 py-2.5 text-xs text-danger">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{formError}</span>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => setComposerOpen(false)}
                  disabled={submitting}
                >
                  Cancel
                </Button>
                <Button type="submit" variant="primary" disabled={submitting}>
                  <Send className="h-4 w-4" />
                  {submitting ? "Submitting Ticket..." : "Submit Ticket"}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      {/* Primary Section Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveTab("tickets")}
            className={cn(
              "rounded-full px-4 py-1.5 text-sm font-medium transition-colors cursor-pointer",
              activeTab === "tickets"
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:bg-secondary hover:text-foreground",
            )}
          >
            My Tickets ({counts.total})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("faqs")}
            className={cn(
              "rounded-full px-4 py-1.5 text-sm font-medium transition-colors cursor-pointer",
              activeTab === "faqs"
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:bg-secondary hover:text-foreground",
            )}
          >
            FAQs & Self-Help
          </button>
        </div>
      </div>

      {activeTab === "tickets" ? (
        <div className="space-y-4">
          {/* Filter + Search bar */}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-1.5">
              {[
                { key: "ALL", label: "All" },
                { key: "OPEN_GROUP", label: "Active" },
                { key: "WAITING_ON_USER", label: "Needs Reply" },
                { key: "RESOLVED_GROUP", label: "Resolved" },
              ].map((filter) => (
                <button
                  key={filter.key}
                  type="button"
                  onClick={() => setStatusFilter(filter.key)}
                  className={cn(
                    "rounded-full px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer",
                    statusFilter === filter.key
                      ? "bg-secondary text-foreground border border-border-strong"
                      : "text-muted-foreground hover:bg-surface-subtle hover:text-foreground",
                  )}
                >
                  {filter.label}
                </button>
              ))}
            </div>

            <div className="relative w-full sm:w-72">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search subject or ticket #..."
                className="pl-9"
              />
            </div>
          </div>

          {loading ? (
            <LoadingState label="Loading your support tickets..." rows={4} />
          ) : error ? (
            <ErrorState
              title="Could not load support tickets"
              description={error}
              action={
                <Button variant="primary" size="sm" onClick={() => window.location.reload()}>
                  Retry
                </Button>
              }
            />
          ) : filteredTickets.length === 0 ? (
            <EmptyState
              icon={MessageSquare}
              title={tickets.length === 0 ? "No support tickets yet" : "No matching tickets"}
              description={
                tickets.length === 0
                  ? "Check the FAQs tab for instant answers or open your first support ticket anytime."
                  : "Try adjusting your status filter or search query."
              }
              action={
                <Button variant="primary" size="sm" onClick={() => setComposerOpen(true)}>
                  <Plus className="h-4 w-4" />
                  New Support Ticket
                </Button>
              }
            />
          ) : (
            <div className="space-y-3">
              {filteredTickets.map((ticket) => (
                <Link
                  key={ticket.id}
                  href={`/dashboard/support/${ticket.id}`}
                  className="block rounded-2xl border border-border bg-card p-4 transition-all hover:border-border-strong hover:bg-surface sm:p-5"
                >
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-medium text-muted-foreground">
                          {ticket.ticket_number}
                        </span>
                        <TicketStatusBadge status={ticket.status} />
                        <TicketPriorityBadge priority={ticket.priority} />
                        <TicketCategoryBadge category={ticket.category} />
                      </div>
                      <h3 className="truncate text-base font-medium text-foreground">
                        {ticket.subject}
                      </h3>
                    </div>

                    <div className="flex items-center justify-between gap-4 text-xs text-muted-foreground sm:justify-end">
                      <span className="inline-flex items-center gap-1.5">
                        <Clock className="h-3.5 w-3.5" />
                        Updated {new Date(ticket.updated_at).toLocaleDateString()}
                      </span>
                      <span className="inline-flex items-center gap-1 font-medium text-foreground">
                        Open
                        <ArrowRight className="h-3.5 w-3.5" />
                      </span>
                    </div>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </div>
      ) : (
        <FaqBrowser
          onSelectCategory={(cat) => setCategory(cat)}
          actionHref={undefined}
        />
      )}
    </div>
  );
}
