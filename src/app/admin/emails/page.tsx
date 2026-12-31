"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useSession } from "next-auth/react";
import Image from "next/image";
import { redirect, useSearchParams } from "next/navigation";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { LoadingState } from "@/components/ui/state";
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  Mail,
  Send,
  Sparkles,
  Users,
  UserCheck,
} from "lucide-react";
import { cn } from "@/lib/utils";

type UserOption = {
  id: string;
  name: string | null;
  email: string;
  plan: string;
  isBanned: boolean;
};

type EmailLog = {
  id: string;
  recipient_email: string;
  subject: string;
  template: string;
  mode: string;
  status: string;
  error_message: string | null;
  created_at: string;
};

type SegmentKey = "ACTIVE" | "ALL" | "BRONZE" | "SILVER" | "GOLD" | "SELECTED";

const PRESET_TEMPLATES = [
  {
    id: "announcement",
    label: "Platform Update",
    eyebrow: "Announcement",
    subject: "New features & performance upgrades on SubDNS",
    heading: "New updates on SubDNS",
    message:
      "We just shipped faster DNS edge propagation, refreshed blog engineering guides, an improved CLI & SDK experience, and real-time email & webhook notifications.\n\nLog in to explore the updated dashboard and developer documentation.",
    ctaLabel: "Open Dashboard",
    ctaUrl: "https://subdns.m2hio.in/dashboard",
  },
  {
    id: "renewal",
    label: "Renewal Notice",
    eyebrow: "Billing Reminder",
    subject: "Check your SubDNS subscription status",
    heading: "Keep your developer quotas active",
    message:
      "Your SubDNS workspace includes automated SSL, Cloudflare edge proxy, API tokens, and dynamic DNS updates.\n\nReview your current billing cycle or upgrade your plan anytime in a single click.",
    ctaLabel: "Manage Billing",
    ctaUrl: "https://subdns.m2hio.in/dashboard/billing",
  },
  {
    id: "maintenance",
    label: "Maintenance Window",
    eyebrow: "Operations Notice",
    subject: "Scheduled DNS control plane maintenance",
    heading: "Upcoming control plane maintenance",
    message:
      "We will perform a brief database and dashboard control-plane upgrade this weekend. Existing DNS records and Cloudflare edge routing will remain 100% online with zero downtime.\n\nCheck live status anytime on our status portal.",
    ctaLabel: "View System Status",
    ctaUrl: "https://subdns.m2hio.in/status",
  },
];

function AdminEmailsInner() {
  const { status } = useSession();
  const searchParams = useSearchParams();
  const initialUserId = searchParams.get("userId") ?? "";
  const initialMode = searchParams.get("mode") === "bulk" || !initialUserId ? "bulk" : "individual";
  const initialSelectedIds = (searchParams.get("userIds") ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [users, setUsers] = useState<UserOption[]>([]);
  const [counts, setCounts] = useState({ all: 0, active: 0, bronze: 0, silver: 0, gold: 0 });
  const [logs, setLogs] = useState<EmailLog[]>([]);

  const [mode, setMode] = useState<"individual" | "bulk">(
    initialSelectedIds.length > 0 ? "bulk" : initialMode,
  );
  const [segment, setSegment] = useState<SegmentKey>(
    initialSelectedIds.length > 0 ? "SELECTED" : "ACTIVE",
  );
  const [selectedUserId, setSelectedUserId] = useState(initialUserId);
  const [customEmail, setCustomEmail] = useState("");
  const [userSearch, setUserSearch] = useState("");

  const [eyebrow, setEyebrow] = useState("Announcement");
  const [subject, setSubject] = useState("");
  const [heading, setHeading] = useState("");
  const [message, setMessage] = useState("");
  const [ctaLabel, setCtaLabel] = useState("");
  const [ctaUrl, setCtaUrl] = useState("");
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const loadData = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/emails");
      if (res.status === 401 || res.status === 403) {
        redirect("/auth/login");
      }
      if (!res.ok) throw new Error("Failed to load email data");
      const data = await res.json();
      setUsers(data.users ?? []);
      setCounts(data.counts ?? { all: 0, active: 0, bronze: 0, silver: 0, gold: 0 });
      setLogs(data.logs ?? []);
    } catch {
      setFeedback({ type: "error", text: "Failed to load users and delivery history" });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (status === "unauthenticated") {
      redirect("/auth/login");
    }
    if (status !== "authenticated") return;

    let cancelled = false;
    fetch("/api/admin/emails")
      .then(async (res) => {
        if (res.status === 401 || res.status === 403) {
          redirect("/auth/login");
        }
        if (!res.ok) throw new Error("Failed to load email data");
        return res.json();
      })
      .then((data) => {
        if (cancelled) return;
        setUsers(data.users ?? []);
        setCounts(data.counts ?? { all: 0, active: 0, bronze: 0, silver: 0, gold: 0 });
        setLogs(data.logs ?? []);
      })
      .catch(() => {
        if (!cancelled) {
          setFeedback({ type: "error", text: "Failed to load users and delivery history" });
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [status]);

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    if (!q) return users;
    return users.filter(
      (u) =>
        u.email.toLowerCase().includes(q) ||
        (u.name || "").toLowerCase().includes(q),
    );
  }, [users, userSearch]);

  const estimatedRecipients = useMemo(() => {
    if (mode === "individual") {
      return selectedUserId || customEmail.trim() ? 1 : 0;
    }
    switch (segment) {
      case "ALL":
        return counts.all;
      case "ACTIVE":
        return counts.active;
      case "BRONZE":
        return counts.bronze;
      case "SILVER":
        return counts.silver;
      case "GOLD":
        return counts.gold;
      case "SELECTED":
        return initialSelectedIds.length;
    }
  }, [mode, segment, counts, selectedUserId, customEmail, initialSelectedIds.length]);

  const applyPreset = (preset: (typeof PRESET_TEMPLATES)[number]) => {
    setEyebrow(preset.eyebrow);
    setSubject(preset.subject);
    setHeading(preset.heading);
    setMessage(preset.message);
    setCtaLabel(preset.ctaLabel);
    setCtaUrl(preset.ctaUrl);
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    if (!subject.trim() || !message.trim()) {
      setFeedback({ type: "error", text: "Subject and message body are required." });
      return;
    }

    if (mode === "individual" && !selectedUserId && !customEmail.trim()) {
      setFeedback({ type: "error", text: "Select a user or enter a recipient email address." });
      return;
    }

    if (mode === "bulk" && !confirm(`Send this email to ${estimatedRecipients} user(s)?`)) {
      return;
    }

    setSending(true);
    try {
      const payload =
        mode === "individual"
          ? {
              mode: "individual",
              userId: selectedUserId || undefined,
              to: selectedUserId ? undefined : customEmail.trim(),
              eyebrow,
              subject,
              heading: heading || subject,
              message,
              ctaLabel,
              ctaUrl,
            }
          : {
              mode: "bulk",
              segment,
              userIds: segment === "SELECTED" ? initialSelectedIds : undefined,
              eyebrow,
              subject,
              heading: heading || subject,
              message,
              ctaLabel,
              ctaUrl,
            };

      const res = await fetch("/api/admin/emails", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const result = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFeedback({ type: "error", text: result.error || "Email dispatch failed" });
        return;
      }

      setFeedback({
        type: "success",
        text: `Dispatched ${result.sent ?? 0} of ${result.total ?? 0} email(s)${
          result.failed ? ` (${result.failed} failed)` : ""
        }.`,
      });
      await loadData();
    } catch {
      setFeedback({ type: "error", text: "Network error while sending emails." });
    } finally {
      setSending(false);
    }
  };

  if (status === "loading" || loading) {
    return <LoadingState label="Loading email system..." rows={5} />;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-medium tracking-tight">Email System</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Send individual notices or bulk campaigns across your SubDNS user base.
          </p>
        </div>

        <div className="inline-flex rounded-full border border-border bg-surface p-1">
          <button
            type="button"
            onClick={() => setMode("bulk")}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-medium transition-colors",
              mode === "bulk"
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <Users className="h-3.5 w-3.5" />
            Bulk Campaign
          </button>
          <button
            type="button"
            onClick={() => setMode("individual")}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-medium transition-colors",
              mode === "individual"
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <UserCheck className="h-3.5 w-3.5" />
            Individual Email
          </button>
        </div>
      </div>

      {feedback && (
        <div
          role="status"
          className={cn(
            "flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm",
            feedback.type === "error"
              ? "border-danger/30 bg-danger-muted text-danger"
              : "border-success/30 bg-success-muted text-success",
          )}
        >
          <span className="inline-flex items-center gap-2">
            {feedback.type === "error" ? (
              <AlertCircle className="h-4 w-4 shrink-0" />
            ) : (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            )}
            {feedback.text}
          </span>
          <button type="button" onClick={() => setFeedback(null)} className="text-xs underline">
            Dismiss
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)]">
        {/* Composer Card */}
        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <CardTitle className="text-base">
                  {mode === "bulk" ? "Compose Bulk Email" : "Compose Individual Email"}
                </CardTitle>
                <CardDescription>
                  Styled with SubDNS email branding and delivered via Resend.
                </CardDescription>
              </div>
              <Badge variant="outline" className="tabular-nums">
                {estimatedRecipients} recipient{estimatedRecipients === 1 ? "" : "s"}
              </Badge>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-2">
              <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                <Sparkles className="h-3.5 w-3.5 text-[#3186ff]" />
                Presets:
              </span>
              {PRESET_TEMPLATES.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => applyPreset(preset)}
                  className="rounded-full border border-border bg-surface px-3 py-1 text-xs font-medium text-foreground transition-colors hover:bg-secondary"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </CardHeader>

          <CardContent>
            <form onSubmit={handleSend} className="space-y-4">
              {mode === "bulk" ? (
                <div className="space-y-2">
                  <Label>Target Audience</Label>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                    {(
                      [
                        { key: "ACTIVE", label: "Active Users", count: counts.active },
                        { key: "ALL", label: "All Users", count: counts.all },
                        { key: "BRONZE", label: "Bronze Plan", count: counts.bronze },
                        { key: "SILVER", label: "Silver Plan", count: counts.silver },
                        { key: "GOLD", label: "Gold Plan", count: counts.gold },
                        ...(initialSelectedIds.length > 0
                          ? [{ key: "SELECTED" as const, label: "Selected Rows", count: initialSelectedIds.length }]
                          : []),
                      ] as const
                    ).map((seg) => (
                      <button
                        key={seg.key}
                        type="button"
                        onClick={() => setSegment(seg.key)}
                        className={cn(
                          "flex items-center justify-between rounded-xl border px-3 py-2 text-xs font-medium transition-colors",
                          segment === seg.key
                            ? "border-[#3186ff] bg-[#edf4ff] text-[#1b4999]"
                            : "border-border bg-card text-foreground hover:bg-surface",
                        )}
                      >
                        <span>{seg.label}</span>
                        <span className="tabular-nums opacity-75">{seg.count}</span>
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor="user-picker">Select Existing User</Label>
                    <Input
                      placeholder="Filter users..."
                      value={userSearch}
                      onChange={(e) => setUserSearch(e.target.value)}
                      className="h-9 text-xs"
                    />
                    <select
                      id="user-picker"
                      value={selectedUserId}
                      onChange={(e) => {
                        setSelectedUserId(e.target.value);
                        if (e.target.value) setCustomEmail("");
                      }}
                      className="h-10 w-full rounded-xl border border-border bg-card px-3 text-sm text-foreground"
                    >
                      <option value="">-- Choose a user --</option>
                      {filteredUsers.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.name ? `${u.name} (${u.email})` : u.email} [{u.plan}]
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="custom-email">Or Direct Email Address</Label>
                    <Input
                      id="custom-email"
                      type="email"
                      placeholder="developer@example.com"
                      value={customEmail}
                      onChange={(e) => {
                        setCustomEmail(e.target.value);
                        if (e.target.value.trim()) setSelectedUserId("");
                      }}
                    />
                    <p className="text-[11px] text-muted-foreground">
                      Direct email overrides the dropdown if no user is chosen.
                    </p>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="email-subject">Subject Line</Label>
                  <Input
                    id="email-subject"
                    required
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    placeholder="New features & updates on SubDNS"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="email-eyebrow">Badge Label</Label>
                  <Input
                    id="email-eyebrow"
                    value={eyebrow}
                    onChange={(e) => setEyebrow(e.target.value)}
                    placeholder="Announcement"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="email-heading">Email Heading</Label>
                <Input
                  id="email-heading"
                  value={heading}
                  onChange={(e) => setHeading(e.target.value)}
                  placeholder="Optional heading (defaults to Subject Line)"
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="email-message">Message Body</Label>
                <textarea
                  id="email-message"
                  required
                  rows={6}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="Write your message here. Separate paragraphs with a blank line."
                  className="w-full rounded-xl border border-border bg-input px-3.5 py-2.5 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="cta-label">Button Label (Optional)</Label>
                  <Input
                    id="cta-label"
                    value={ctaLabel}
                    onChange={(e) => setCtaLabel(e.target.value)}
                    placeholder="Open Dashboard"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="cta-url">Button URL (Optional)</Label>
                  <Input
                    id="cta-url"
                    value={ctaUrl}
                    onChange={(e) => setCtaUrl(e.target.value)}
                    placeholder="https://subdns.m2hio.in/dashboard"
                  />
                </div>
              </div>

              <div className="pt-2">
                <Button type="submit" variant="primary" disabled={sending || estimatedRecipients === 0}>
                  {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                  {sending
                    ? "Sending..."
                    : mode === "bulk"
                      ? `Send to ${estimatedRecipients} User(s)`
                      : "Send Email"}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>

        {/* Live Branded Email Preview */}
        <Card className="overflow-hidden">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Mail className="h-4 w-4 text-[#3186ff]" />
              Live Email Preview
            </CardTitle>
            <CardDescription>Approximate rendering of the SubDNS email card.</CardDescription>
          </CardHeader>
          <CardContent className="bg-[#f8f9fc] p-4 sm:p-6">
            <div className="overflow-hidden rounded-3xl border border-[#e4e7ec] bg-white shadow-sm">
              <div className="h-[3px] w-full bg-gradient-to-r from-[#5cc6fc] via-[#3186ff] to-[#121317]" />
              <div className="flex items-center justify-between border-b border-[#f0f2f6] bg-gradient-to-b from-[#edf6ff]/50 to-white px-5 py-4">
                <div className="flex items-center gap-2.5">
                  <Image
                    src="/brand/subdns-logo.png"
                    alt="SubDNS"
                    width={28}
                    height={28}
                    className="h-7 w-7 rounded-lg"
                  />
                  <span className="text-sm font-semibold tracking-tight text-[#121317]">SubDNS</span>
                </div>
                <span className="rounded-full bg-[#edf4ff] px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-[#2563eb]">
                  {eyebrow || "Announcement"}
                </span>
              </div>

              <div className="space-y-3 p-5 sm:p-6">
                <h2 className="text-lg font-medium tracking-tight text-[#121317]">
                  {heading || subject || "Your email heading appears here"}
                </h2>
                <div className="h-px bg-[#f0f2f6]" />
                <div className="space-y-2 text-sm leading-relaxed text-[#45474d]">
                  {(message || "Your email message paragraphs will appear here cleanly formatted for light mobile and desktop clients.")
                    .split(/\n{2,}/)
                    .map((para, i) => (
                      <p key={i} className="whitespace-pre-wrap break-words">
                        {para}
                      </p>
                    ))}
                </div>
                {ctaLabel && ctaUrl && (
                  <div className="pt-2">
                    <span className="inline-block rounded-full bg-[#121317] px-5 py-2.5 text-xs font-medium text-white">
                      {ctaLabel}
                    </span>
                  </div>
                )}
              </div>
            </div>

            <div className="mt-4 px-2 text-center text-[11px] leading-relaxed text-[#6b7280]">
              <p>Sent by <span className="font-medium text-[#121317]">SubDNS</span> &middot; Managed Subdomain &amp; Edge DNS Platform</p>
              <p className="mt-1 text-[#45474d]">Home &middot; Dashboard &middot; Documentation &middot; Status</p>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Recent Email Logs */}
      <Card className="overflow-hidden">
        <CardHeader>
          <CardTitle className="text-base">Recent Email Deliveries</CardTitle>
          <CardDescription>
            Tracks sent and failed deliveries when email_logs migration is applied.
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          {logs.length === 0 ? (
            <p className="px-6 py-8 text-center text-sm text-muted-foreground">
              No email logs recorded yet.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border bg-surface-subtle/50 text-left text-xs uppercase text-muted-foreground">
                    <th className="px-4 py-2.5 font-medium">Recipient</th>
                    <th className="px-4 py-2.5 font-medium">Subject</th>
                    <th className="px-4 py-2.5 font-medium">Mode</th>
                    <th className="px-4 py-2.5 font-medium">Template</th>
                    <th className="px-4 py-2.5 font-medium">Status</th>
                    <th className="px-4 py-2.5 font-medium">Sent</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {logs.map((log) => (
                    <tr key={log.id} className="hover:bg-surface-subtle/40">
                      <td className="px-4 py-3 font-mono text-xs">{log.recipient_email}</td>
                      <td className="max-w-[260px] truncate px-4 py-3 text-xs">{log.subject}</td>
                      <td className="px-4 py-3">
                        <Badge variant="outline">{log.mode}</Badge>
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-muted-foreground">{log.template}</td>
                      <td className="px-4 py-3">
                        <Badge variant={log.status === "sent" ? "success" : "destructive"}>
                          {log.status}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 text-xs text-muted-foreground">
                        {new Date(log.created_at).toLocaleString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

export default function AdminEmailsPage() {
  return (
    <Suspense fallback={<LoadingState label="Loading email system..." rows={5} />}>
      <AdminEmailsInner />
    </Suspense>
  );
}
