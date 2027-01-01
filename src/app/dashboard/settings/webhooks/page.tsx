"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { LoadingState, EmptyState } from "@/components/ui/state";
import { Loader2, Plus, Trash2, Send, AlertCircle, Pencil, History, ArrowLeft, Bell, Webhook as WebhookIcon, Lock } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";

interface Webhook {
  id: string;
  url: string;
  events: string[];
  is_active: boolean;
  secret: string | null;
  last_sent_at: string | null;
  last_status: number | null;
  created_at: string;
}

interface Delivery {
  id: string;
  webhook_id: string;
  event: string;
  status: number;
  response_body: string | null;
  created_at: string;
}

const webhookEvents = [
  { value: "subdomain.created", label: "Subdomain Created" },
  { value: "dns.created", label: "DNS Record Created" },
  { value: "dns.updated", label: "DNS Record Updated" },
  { value: "subdomain.down", label: "Subdomain Down" },
  { value: "account.banned", label: "Account Suspended" },
  { value: "plan.changed", label: "Plan Changed" },
  { value: "report.status", label: "Report Status" },
  { value: "api_key.created", label: "API Key Created" },
];

export default function WebhookSettingsPage() {
  const [webhooks, setWebhooks] = useState<Webhook[]>([]);
  const [webhooksAllowed, setWebhooksAllowed] = useState(true);
  const [webhookLimit, setWebhookLimit] = useState(0);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [url, setUrl] = useState("");
  const [secret, setSecret] = useState("");
  const [selectedEvents, setSelectedEvents] = useState<string[]>(["subdomain.created", "dns.created"]);
  const [saving, setSaving] = useState(false);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [upgradeUrl, setUpgradeUrl] = useState<string | null>(null);
  const [editingWebhook, setEditingWebhook] = useState<Webhook | null>(null);
  const [editUrl, setEditUrl] = useState("");
  const [editSecret, setEditSecret] = useState("");
  const [editEvents, setEditEvents] = useState<string[]>([]);
  const [editIsActive, setEditIsActive] = useState(true);
  const [editSaving, setEditSaving] = useState(false);
  const [editError, setEditError] = useState("");

  const [deliveryLogs, setDeliveryLogs] = useState<Record<string, Delivery[]>>({});
  const [loadingDeliveries, setLoadingDeliveries] = useState<string | null>(null);

  const fetchWebhooks = async () => {
    try {
      const res = await fetch("/api/webhooks");
      if (res.ok) {
        const data = await res.json();
        setWebhooks(Array.isArray(data) ? data : (data.webhooks ?? []));
        if (!Array.isArray(data)) {
          setWebhooksAllowed(data.allowed !== false && (data.limit ?? 1) > 0);
          setWebhookLimit(data.limit ?? 0);
        }
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchWebhooks();
  }, []);

  const toggleEvent = (event: string) => {
    setSelectedEvents((prev) =>
      prev.includes(event) ? prev.filter((e) => e !== event) : [...prev, event],
    );
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setUpgradeUrl(null);
    setSaving(true);

    try {
      const res = await fetch("/api/webhooks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url, events: selectedEvents, secret: secret || undefined }),
      });

      if (res.ok) {
        await fetchWebhooks();
        setShowForm(false);
        setUrl("");
        setSecret("");
        setSelectedEvents(["subdomain.created", "dns.created"]);
      } else {
        const data = await res.json().catch(() => ({}));
        setError(data.error || "Failed to create webhook");
        setUpgradeUrl(data.upgradeUrl || (res.status === 429 || res.status === 403 ? "/dashboard/upgrade" : null));
      }
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    const res = await fetch(`/api/webhooks/${id}`, { method: "DELETE" });
    if (res.ok) setWebhooks((prev) => prev.filter((w) => w.id !== id));
  };

  const startEdit = (webhook: Webhook) => {
    setEditingWebhook(webhook);
    setEditUrl(webhook.url);
    setEditSecret(webhook.secret || "");
    setEditEvents(webhook.events);
    setEditIsActive(webhook.is_active);
    setEditError("");
  };

  const handleEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingWebhook) return;
    setEditError("");
    setEditSaving(true);
    try {
      const res = await fetch(`/api/webhooks/${editingWebhook.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url: editUrl,
          events: editEvents,
          secret: editSecret || null,
          is_active: editIsActive,
        }),
      });
      if (res.ok) {
        await fetchWebhooks();
        setEditingWebhook(null);
      } else {
        const data = await res.json();
        setEditError(data.error || "Failed to update webhook");
      }
    } finally {
      setEditSaving(false);
    }
  };

  const toggleEditEvent = (event: string) => {
    setEditEvents((prev) =>
      prev.includes(event) ? prev.filter((e) => e !== event) : [...prev, event],
    );
  };

  const fetchDeliveries = async (webhookId: string) => {
    if (deliveryLogs[webhookId]) {
      setDeliveryLogs((prev) => {
        const next = { ...prev };
        delete next[webhookId];
        return next;
      });
      return;
    }
    setLoadingDeliveries(webhookId);
    try {
      const res = await fetch(`/api/webhooks/deliveries?webhook_id=${webhookId}`);
      if (res.ok) {
        const data = await res.json();
        setDeliveryLogs((prev) => ({
          ...prev,
          [webhookId]: Array.isArray(data) ? data : (data.deliveries ?? []),
        }));
      }
    } finally {
      setLoadingDeliveries(null);
    }
  };

  const handleTest = async (id: string) => {
    setTestingId(id);
    const res = await fetch(`/api/webhooks/${id}/test`, { method: "POST" });
    if (res.ok) {
      const result = await res.json();
      setWebhooks((prev) =>
        prev.map((w) =>
          w.id === id ? { ...w, last_status: result.status, last_sent_at: new Date().toISOString() } : w,
        ),
      );
    }
    setTestingId(null);
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-2xl">
        <LoadingState label="Loading webhooks..." rows={3} />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link
            href="/dashboard/settings"
            aria-label="Back to settings"
            className={buttonVariants({ variant: "ghost", size: "icon-sm" })}
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div>
            <h1 className="text-xl font-medium tracking-tight">Webhooks</h1>
            <p className="mt-0.5 text-sm text-muted-foreground">Send real-time events to your endpoints.</p>
          </div>
        </div>
        <Button
          onClick={() => setShowForm(!showForm)}
          disabled={!webhooksAllowed}
          variant="primary"
          size="sm"
        >
          <Plus className="h-4 w-4" /> Add Webhook
        </Button>
      </div>

      {!loading && !webhooksAllowed && (
        <Card className="border-[#3186ff]/30 bg-[#edf4ff]/60">
          <CardContent className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <Lock className="mt-0.5 h-5 w-5 shrink-0 text-[#3186ff]" />
              <div>
                <p className="text-sm font-medium text-foreground">
                  Webhooks require Silver (₹49/mo) or Gold (₹149/mo)
                </p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Receive signed HTTP notifications on DNS, uptime, and security events (limit: {webhookLimit}).
                </p>
              </div>
            </div>
            <Link href="/dashboard/upgrade?plan=SILVER" className={buttonVariants({ variant: "primary", size: "sm" })}>
              Upgrade Plan
            </Link>
          </CardContent>
        </Card>
      )}

      <nav aria-label="Settings sections" className="inline-flex flex-wrap gap-1 rounded-full bg-surface-subtle p-1 text-sm">
        <Link
          href="/dashboard/settings"
          className="flex items-center gap-2 rounded-full px-4 py-1.5 text-muted-foreground transition-colors hover:text-foreground"
        >
          Profile
        </Link>
        <Link
          href="/dashboard/settings/notifications"
          className="flex items-center gap-2 rounded-full px-4 py-1.5 text-muted-foreground transition-colors hover:text-foreground"
        >
          <Bell className="h-4 w-4" />
          Notifications
        </Link>
        <Link
          href="/dashboard/settings/webhooks"
          className="flex items-center gap-2 rounded-full bg-card px-4 py-1.5 font-medium text-foreground shadow-xs"
        >
          <WebhookIcon className="h-4 w-4" />
          Webhooks
        </Link>
      </nav>

      {showForm && (
        <Card>
          <CardHeader>
            <CardTitle>New Webhook</CardTitle>
            <CardDescription>Configure a new webhook endpoint</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreate} className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="wh-url">Endpoint URL</Label>
                <Input
                  id="wh-url"
                  placeholder="https://example.com/webhook"
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="wh-secret">Secret (optional)</Label>
                <Input
                  id="wh-secret"
                  placeholder="Used to sign webhook payloads"
                  value={secret}
                  onChange={(e) => setSecret(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label>Events</Label>
                <div className="flex flex-wrap gap-2">
                  {webhookEvents.map((ev) => {
                    const selected = selectedEvents.includes(ev.value);
                    return (
                      <button
                        key={ev.value}
                        type="button"
                        onClick={() => toggleEvent(ev.value)}
                        className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                          selected
                            ? "bg-primary text-primary-foreground"
                            : "bg-surface-subtle text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        {ev.label}
                      </button>
                    );
                  })}
                </div>
              </div>
              {error && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-danger-muted px-3.5 py-2.5 text-sm text-danger">
                  <span className="flex items-center gap-2">
                    <AlertCircle className="h-4 w-4 shrink-0" /> {error}
                  </span>
                  {upgradeUrl && (
                    <Link href={upgradeUrl} className="font-medium underline underline-offset-2">
                      Upgrade Plan
                    </Link>
                  )}
                </div>
              )}
              <div className="flex gap-2">
                <Button type="submit" variant="primary" size="sm" disabled={saving || selectedEvents.length === 0}>
                  {saving ? "Creating..." : "Create Webhook"}
                </Button>
                <Button type="button" variant="secondary" size="sm" onClick={() => setShowForm(false)}>
                  Cancel
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      {webhooks.length === 0 ? (
        <EmptyState
          icon={WebhookIcon}
          title="No webhooks configured"
          description="Add a webhook endpoint to receive real-time event notifications."
        />
      ) : (
        <div className="space-y-4">
          {webhooks.map((webhook) => (
            <Card key={webhook.id}>
              <CardHeader className="flex flex-row items-start justify-between gap-3">
                <div className="min-w-0 space-y-1.5">
                  <CardTitle className="break-all font-mono text-sm font-medium">{webhook.url}</CardTitle>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant={webhook.is_active ? "success" : "outline"}>
                      {webhook.is_active ? "Active" : "Inactive"}
                    </Badge>
                    {webhook.last_status !== null && (
                      <span className="text-xs text-muted-foreground">
                        Last: {webhook.last_status === 0 ? "Failed" : webhook.last_status}
                      </span>
                    )}
                  </div>
                </div>
                <div className="flex shrink-0 gap-1">
                  <Button variant="secondary" size="icon-sm" onClick={() => startEdit(webhook)} aria-label="Edit webhook">
                    <Pencil className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    variant="secondary"
                    size="icon-sm"
                    onClick={() => fetchDeliveries(webhook.id)}
                    disabled={loadingDeliveries === webhook.id}
                    aria-label="Toggle delivery logs"
                  >
                    {loadingDeliveries === webhook.id ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <History className="h-3.5 w-3.5" />
                    )}
                  </Button>
                  <Button
                    variant="secondary"
                    size="icon-sm"
                    onClick={() => handleTest(webhook.id)}
                    disabled={testingId === webhook.id}
                    aria-label="Send test payload"
                  >
                    {testingId === webhook.id ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Send className="h-3.5 w-3.5" />
                    )}
                  </Button>
                  <Button variant="secondary" size="icon-sm" onClick={() => handleDelete(webhook.id)} aria-label="Delete webhook">
                    <Trash2 className="h-3.5 w-3.5 text-danger" />
                  </Button>
                </div>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="flex flex-wrap gap-1.5">
                  {(Array.isArray(webhook.events) ? webhook.events : []).map((ev) => (
                    <Badge key={ev} variant="outline" className="font-mono text-xs">
                      {ev}
                    </Badge>
                  ))}
                </div>

                {deliveryLogs[webhook.id] && (
                  <div className="space-y-2 border-t border-border pt-3">
                    <p className="text-xs font-medium text-muted-foreground">Delivery Logs</p>
                    {deliveryLogs[webhook.id].length === 0 ? (
                      <p className="text-xs text-muted-foreground">No deliveries yet</p>
                    ) : (
                      <div className="max-h-48 space-y-1.5 overflow-y-auto">
                        {deliveryLogs[webhook.id].map((d) => (
                          <div
                            key={d.id}
                            className="flex items-center justify-between rounded-xl bg-surface-subtle px-3 py-2 text-xs"
                          >
                            <div className="flex items-center gap-2">
                              <span
                                className={
                                  d.status >= 200 && d.status < 300
                                    ? "font-mono font-medium text-success"
                                    : "font-mono font-medium text-danger"
                                }
                              >
                                {d.status || "Failed"}
                              </span>
                              <span className="font-mono text-muted-foreground">{d.event}</span>
                            </div>
                            <span className="text-muted-foreground">{new Date(d.created_at).toLocaleString()}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Dialog open={!!editingWebhook} onOpenChange={(open) => { if (!open) setEditingWebhook(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit Webhook</DialogTitle>
            <DialogDescription>Update webhook endpoint settings</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleEdit} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="edit-wh-url">Endpoint URL</Label>
              <Input id="edit-wh-url" value={editUrl} onChange={(e) => setEditUrl(e.target.value)} required />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="edit-wh-secret">Secret (optional)</Label>
              <Input
                id="edit-wh-secret"
                value={editSecret}
                onChange={(e) => setEditSecret(e.target.value)}
                placeholder="Leave blank to keep current"
              />
            </div>
            <div className="space-y-2">
              <Label>Events</Label>
              <div className="flex flex-wrap gap-2">
                {webhookEvents.map((ev) => {
                  const selected = editEvents.includes(ev.value);
                  return (
                    <button
                      key={ev.value}
                      type="button"
                      onClick={() => toggleEditEvent(ev.value)}
                      className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                        selected
                          ? "bg-primary text-primary-foreground"
                          : "bg-surface-subtle text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {ev.label}
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Switch id="edit-active" checked={editIsActive} onCheckedChange={setEditIsActive} />
              <Label htmlFor="edit-active" className="cursor-pointer">Active</Label>
            </div>
            {editError && (
              <div className="flex items-center gap-2 text-sm text-danger">
                <AlertCircle className="h-4 w-4" /> {editError}
              </div>
            )}
            <div className="flex gap-2">
              <Button type="submit" variant="primary" size="sm" disabled={editSaving || editEvents.length === 0}>
                {editSaving ? "Saving..." : "Save Changes"}
              </Button>
              <Button type="button" variant="secondary" size="sm" onClick={() => setEditingWebhook(null)}>
                Cancel
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
