"use client";

import { useState, useEffect } from "react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { LoadingState, EmptyState } from "@/components/ui/state";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogClose,
} from "@/components/ui/dialog";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "@/components/ui/select";
import { toast } from "@/components/ui/use-toast";
import { WebhookRow, WebhookDelivery, DEVELOPER_WEBHOOK_EVENTS, DEVELOPER_EVENT_LABELS } from "@/lib/webhook-constants";
import { Loader2, Plus, Trash2, Play, Edit3, Globe, Key, Eye, EyeOff, RefreshCw, ChevronDown, ChevronUp } from "lucide-react";

interface WebhookForm {
  url: string;
  secret: string;
  max_retries: number;
  events: string[];
}

const defaultForm: WebhookForm = {
  url: "",
  secret: "",
  max_retries: 3,
  events: [],
};

export default function WebhooksPage() {
  const [webhooks, setWebhooks] = useState<WebhookRow[]>([]);
  const [total, setTotal] = useState(0);
  const [limit, setLimit] = useState(0);
  const [loading, setLoading] = useState(true);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<WebhookRow | null>(null);
  const [form, setForm] = useState<WebhookForm>(defaultForm);
  const [saving, setSaving] = useState(false);
  const [toggling, setToggling] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [testing, setTesting] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [deliveries, setDeliveries] = useState<Record<string, WebhookDelivery[]>>({});
  const [deliveriesLoading, setDeliveriesLoading] = useState<string | null>(null);
  const [revealedSecret, setRevealedSecret] = useState<string | null>(null);
  const [regenerating, setRegenerating] = useState<string | null>(null);

  const fetchWebhooks = async () => {
    try {
      const res = await fetch("/api/webhooks");
      const data = await res.json();
      setWebhooks(data.webhooks || (Array.isArray(data) ? data : []));
      setTotal(data.total || 0);
      setLimit(data.limit || 0);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchWebhooks();
  }, []);

  const openCreate = () => {
    setEditing(null);
    setForm(defaultForm);
    setDialogOpen(true);
  };

  const openEdit = (w: WebhookRow) => {
    setEditing(w);
    setForm({
      url: w.url,
      secret: "",
      max_retries: w.max_retries,
      events: [...w.events],
    });
    setDialogOpen(true);
  };

  const handleSave = async () => {
    if (!form.url) {
      toast({ title: "Validation Error", description: "URL is required", variant: "destructive" });
      return;
    }
    if (form.events.length === 0) {
      toast({ title: "Validation Error", description: "Select at least one event", variant: "destructive" });
      return;
    }

    setSaving(true);
    try {
      const body: Record<string, unknown> = {
        url: form.url,
        events: form.events,
        max_retries: form.max_retries,
      };
      if (form.secret) {
        body.secret = form.secret;
      } else if (editing) {
        body.secret = null;
      }

      const res = await fetch(editing ? `/api/webhooks/${editing.id}` : "/api/webhooks", {
        method: editing ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: "Request failed" }));
        throw new Error(err.error || "Request failed");
      }

      toast({
        title: editing ? "Webhook Updated" : "Webhook Created",
        description: editing ? "Your webhook has been updated." : "Your new webhook has been created.",
        variant: "success",
      });
      setDialogOpen(false);
      fetchWebhooks();
    } catch (err) {
      toast({
        title: "Error",
        description: err instanceof Error ? err.message : "Something went wrong",
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  };

  const handleToggle = async (id: string, active: boolean) => {
    setToggling(id);
    try {
      const res = await fetch(`/api/webhooks/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ is_active: active }),
      });
      if (!res.ok) throw new Error("Failed to toggle webhook");
      toast({
        title: active ? "Webhook Activated" : "Webhook Deactivated",
        variant: "success",
      });
      fetchWebhooks();
    } catch (err) {
      toast({
        title: "Error",
        description: err instanceof Error ? err.message : "Failed to toggle",
        variant: "destructive",
      });
    } finally {
      setToggling(null);
    }
  };

  const handleDelete = async (id: string) => {
    if (!window.confirm("Delete this webhook? This action cannot be undone.")) return;
    setDeleting(id);
    try {
      const res = await fetch(`/api/webhooks/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Failed to delete webhook");
      toast({ title: "Webhook Deleted", variant: "success" });
      fetchWebhooks();
    } catch (err) {
      toast({
        title: "Error",
        description: err instanceof Error ? err.message : "Failed to delete",
        variant: "destructive",
      });
    } finally {
      setDeleting(null);
    }
  };

  const handleTest = async (id: string) => {
    setTesting(id);
    try {
      const res = await fetch(`/api/webhooks/${id}/test`, { method: "POST" });
      const data = await res.json();
      if (data.ok) {
        toast({
          title: "Test Successful",
          description: `Status ${data.status} (${data.duration_ms}ms)`,
          variant: "success",
        });
      } else {
        toast({
          title: "Test Failed",
          description: `Status ${data.status} (${data.duration_ms}ms)`,
          variant: "destructive",
        });
      }
    } catch (err) {
      toast({
        title: "Test Error",
        description: err instanceof Error ? err.message : "Failed to send test",
        variant: "destructive",
      });
    } finally {
      setTesting(null);
    }
  };

  const fetchDeliveries = async (webhookId: string) => {
    if (deliveries[webhookId]) return;
    setDeliveriesLoading(webhookId);
    try {
      const res = await fetch(`/api/webhooks/${webhookId}/deliveries`);
      if (res.ok) {
        const data = await res.json();
        setDeliveries((prev) => ({ ...prev, [webhookId]: data || [] }));
      }
    } catch {
      // silently fail
    } finally {
      setDeliveriesLoading(null);
    }
  };

  const toggleExpanded = (webhookId: string) => {
    if (expandedId === webhookId) {
      setExpandedId(null);
    } else {
      setExpandedId(webhookId);
      fetchDeliveries(webhookId);
    }
  };

  const handleRegenerateSecret = async (id: string) => {
    setRegenerating(id);
    try {
      const res = await fetch(`/api/webhooks/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ regen_secret: true }),
      });
      if (!res.ok) throw new Error("Failed to regenerate secret");
      toast({ title: "Secret Regenerated", variant: "success" });
      fetchWebhooks();
    } catch (err) {
      toast({
        title: "Error",
        description: err instanceof Error ? err.message : "Failed to regenerate secret",
        variant: "destructive",
      });
    } finally {
      setRegenerating(null);
    }
  };

  if (loading) {
    return <LoadingState label="Loading webhooks..." rows={4} />;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-medium tracking-tight">Webhooks</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Manage incoming webhook endpoints. {total} of {limit} used.
          </p>
        </div>
        <Button
          variant="primary"
          size="sm"
          onClick={openCreate}
          disabled={total >= limit}
        >
          <Plus className="h-4 w-4" />
          Add Webhook
        </Button>
      </div>

      {webhooks.length === 0 ? (
        <EmptyState
          icon={Globe}
          title="No webhooks yet"
          description="Create your first webhook endpoint to receive real-time events."
        />
      ) : (
        <div className="space-y-3">
          {webhooks.map((webhook) => (
            <Card key={webhook.id}>
              <CardHeader className="pb-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-2">
                    <Globe className="h-4 w-4 shrink-0 text-muted-foreground" />
                    <CardTitle className="truncate font-mono text-sm font-medium">{webhook.url}</CardTitle>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <Badge variant={webhook.is_active ? "success" : "outline"}>
                      {webhook.is_active ? "Active" : "Inactive"}
                    </Badge>
                    <Switch
                      checked={webhook.is_active}
                      onCheckedChange={(checked) => handleToggle(webhook.id, checked)}
                      disabled={toggling === webhook.id}
                    />
                  </div>
                </div>
                <CardDescription className="mt-2 flex flex-wrap gap-1.5">
                  {webhook.events.map((event) => (
                    <Badge key={event} variant="outline" className="text-xs">
                      {DEVELOPER_EVENT_LABELS[event] || event}
                    </Badge>
                  ))}
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
                  <div className="flex flex-wrap items-center gap-4 text-muted-foreground">
                    {webhook.secret && (
                      <span className="flex items-center gap-1.5">
                        <Key className="h-3.5 w-3.5" />
                        {revealedSecret === webhook.id ? (
                          <code className="rounded bg-surface-subtle px-1.5 py-0.5 font-mono text-xs">{webhook.secret}</code>
                        ) : (
                          "Secret configured"
                        )}
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label={revealedSecret === webhook.id ? "Hide secret" : "Reveal secret"}
                          onClick={() =>
                            setRevealedSecret(revealedSecret === webhook.id ? null : webhook.id)
                          }
                        >
                          {revealedSecret === webhook.id ? (
                            <EyeOff className="h-3.5 w-3.5" />
                          ) : (
                            <Eye className="h-3.5 w-3.5" />
                          )}
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label="Regenerate secret"
                          onClick={() => handleRegenerateSecret(webhook.id)}
                          disabled={regenerating === webhook.id}
                        >
                          {regenerating === webhook.id ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <RefreshCw className="h-3.5 w-3.5" />
                          )}
                        </Button>
                      </span>
                    )}
                    <span className="text-xs tabular-nums">Max {webhook.max_retries} retries</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => handleTest(webhook.id)}
                      disabled={testing === webhook.id}
                    >
                      {testing === webhook.id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Play className="h-3.5 w-3.5" />
                      )}
                      Test
                    </Button>
                    <Button variant="outline" size="sm" onClick={() => openEdit(webhook)}>
                      <Edit3 className="h-3.5 w-3.5" />
                      Edit
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      className="border-danger/30 text-danger hover:bg-danger-muted hover:text-danger"
                      onClick={() => handleDelete(webhook.id)}
                      disabled={deleting === webhook.id}
                    >
                      {deleting === webhook.id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Trash2 className="h-3.5 w-3.5" />
                      )}
                      Delete
                    </Button>
                  </div>
                </div>
                <div className="mt-3 border-t border-border pt-3">
                  <Button
                    variant="ghost"
                    size="sm"
                    className="w-full justify-between text-xs text-muted-foreground"
                    onClick={() => toggleExpanded(webhook.id)}
                  >
                    <span>Delivery Logs</span>
                    {expandedId === webhook.id ? (
                      <ChevronUp className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5" />
                    )}
                  </Button>
                  {expandedId === webhook.id && (
                    <div className="mt-2 space-y-1.5">
                      {deliveriesLoading === webhook.id ? (
                        <div className="flex items-center justify-center py-4">
                          <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
                        </div>
                      ) : (deliveries[webhook.id]?.length ?? 0) > 0 ? (
                        deliveries[webhook.id].map((delivery) => (
                          <div
                            key={delivery.id}
                            className="flex items-center justify-between rounded-xl border border-border bg-surface-subtle/40 px-3 py-2 text-xs"
                          >
                            <div className="flex items-center gap-2">
                              <Badge variant={delivery.ok ? "success" : "destructive"} className="text-[10px]">
                                {delivery.status}
                              </Badge>
                              <span className="font-mono text-muted-foreground">{delivery.status ?? "—"}</span>
                            </div>
                            <span className="text-muted-foreground">
                              {new Date(delivery.created_at).toLocaleString()}
                            </span>
                          </div>
                        ))
                      ) : (
                        <p className="py-2 text-center text-xs text-muted-foreground">No deliveries yet</p>
                      )}
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{editing ? "Edit Webhook" : "Create Webhook"}</DialogTitle>
            <DialogDescription>
              {editing
                ? "Update your webhook endpoint settings."
                : "Add a new webhook endpoint to receive events."}
            </DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSave();
            }}
            className="space-y-4"
          >
            <div className="space-y-1.5">
              <Label htmlFor="url">URL</Label>
              <Input
                id="url"
                value={form.url}
                onChange={(e) => setForm((f) => ({ ...f, url: e.target.value }))}
                placeholder="https://example.com/webhook"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="secret">
                Secret{" "}
                {editing && (
                  <span className="text-muted-foreground">(leave empty to keep current)</span>
                )}
              </Label>
              <Input
                id="secret"
                value={form.secret}
                onChange={(e) => setForm((f) => ({ ...f, secret: e.target.value }))}
                placeholder={editing ? "Enter new secret to change" : "Optional signing secret"}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="max_retries">Max Retries</Label>
              <Select
                value={String(form.max_retries)}
                onValueChange={(v) => setForm((f) => ({ ...f, max_retries: Number(v) }))}
              >
                <SelectTrigger id="max_retries">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Array.from({ length: 11 }, (_, i) => (
                    <SelectItem key={i} value={String(i)}>
                      {i}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Events</Label>
              <div className="grid max-h-48 grid-cols-1 gap-2 overflow-y-auto rounded-xl border border-border p-3 sm:grid-cols-2">
                {DEVELOPER_WEBHOOK_EVENTS.map((event) => (
                  <label key={event} className="flex cursor-pointer items-center gap-2 text-sm">
                    <Checkbox
                      checked={form.events.includes(event)}
                      onCheckedChange={(checked) => {
                        setForm((f) => ({
                          ...f,
                          events: checked
                            ? [...f.events, event]
                            : f.events.filter((e) => e !== event),
                        }));
                      }}
                    />
                    <span>{DEVELOPER_EVENT_LABELS[event]}</span>
                  </label>
                ))}
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <DialogClose asChild>
                <Button variant="secondary" type="button">
                  Cancel
                </Button>
              </DialogClose>
              <Button type="submit" disabled={saving}>
                {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                {editing ? "Update Webhook" : "Create Webhook"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
