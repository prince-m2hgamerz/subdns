"use client";

import { useState, useEffect, useCallback } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { LoadingState, EmptyState } from "@/components/ui/state";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { HeartPulse, Plus, Trash2, Play, Pause, RefreshCw, Clock, Activity, Pencil, Lock } from "lucide-react";

interface Subdomain {
  id: string;
  name: string;
}

interface Monitor {
  id: string;
  subdomainId: string;
  label: string;
  url: string;
  checkInterval: number;
  timeout: number;
  isActive: boolean;
  lastStatus: string | null;
  lastCheckedAt: string | null;
  uptimePercentage: number;
  subdomainName: string | null;
  createdAt: string;
}

export default function UptimePage() {
  const [monitors, setMonitors] = useState<Monitor[]>([]);
  const [allowed, setAllowed] = useState(true);
  const [monitorLimit, setMonitorLimit] = useState(0);
  const [subdomains, setSubdomains] = useState<Subdomain[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({ subdomainId: "", label: "", url: "", checkInterval: 5, timeout: 30 });
  const [creating, setCreating] = useState(false);
  const [checkingId, setCheckingId] = useState<string | null>(null);
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [createError, setCreateError] = useState("");
  const [upgradeUrl, setUpgradeUrl] = useState<string | null>(null);

  const [editingMonitor, setEditingMonitor] = useState<Monitor | null>(null);
  const [editForm, setEditForm] = useState({ label: "", url: "", checkInterval: 5, timeout: 30, isActive: true });
  const [saving, setSaving] = useState(false);
  const [now] = useState(() => Date.now());

  const fetchMonitors = useCallback(() => {
    fetch("/api/uptime")
      .then((r) => r.json())
      .then((res) => {
        if (res.success) {
          setMonitors(res.data);
          setAllowed(res.allowed !== false);
          setMonitorLimit(res.limit ?? 0);
        }
      })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    fetchMonitors();
    fetch("/api/subdomains")
      .then((r) => r.json())
      .then((res) => {
        if (res.subdomains) setSubdomains(res.subdomains);
      })
      .catch(() => {});
  }, [fetchMonitors]);

  const validate = () => {
    const errors: Record<string, string> = {};
    if (!form.subdomainId) errors.subdomainId = "Select a subdomain";
    if (!form.label.trim()) errors.label = "Label is required";
    if (!form.url.trim()) errors.url = "URL is required";
    else if (!/^https?:\/\/.+/.test(form.url)) errors.url = "Enter a valid URL (http:// or https://)";
    setFormErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleCreate = async () => {
    setCreateError("");
    setUpgradeUrl(null);
    if (!validate()) return;
    setCreating(true);
    const res = await fetch("/api/uptime", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(form),
    });
    const data = await res.json().catch(() => ({}));
    setCreating(false);
    if (data.success) {
      setShowForm(false);
      setForm({ subdomainId: "", label: "", url: "", checkInterval: 5, timeout: 30 });
      setFormErrors({});
      fetchMonitors();
    } else {
      setCreateError(data.error || "Failed to create monitor");
      setUpgradeUrl(data.upgradeUrl || (res.status === 429 || res.status === 403 ? "/dashboard/upgrade" : null));
    }
  };

  const updateField = (field: string, value: string | number) => {
    setForm({ ...form, [field]: value });
    if (formErrors[field]) setFormErrors({ ...formErrors, [field]: "" });
  };

  const handleToggle = async (id: string) => {
    await fetch(`/api/uptime/${id}`, { method: "PATCH" });
    fetchMonitors();
  };

  const handleDelete = async (id: string) => {
    await fetch(`/api/uptime/${id}`, { method: "DELETE" });
    fetchMonitors();
  };

  const handleRunCheck = async (id: string) => {
    setCheckingId(id);
    await fetch(`/api/uptime/${id}`, { method: "POST" });
    setCheckingId(null);
    fetchMonitors();
  };

  const handleEditOpen = (m: Monitor) => {
    setEditingMonitor(m);
    setEditForm({ label: m.label, url: m.url, checkInterval: m.checkInterval, timeout: m.timeout, isActive: m.isActive });
  };

  const handleEditSave = async () => {
    if (!editingMonitor) return;
    setSaving(true);
    const res = await fetch(`/api/uptime/${editingMonitor.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(editForm),
    });
    const data = await res.json();
    setSaving(false);
    if (data.success) {
      setEditingMonitor(null);
      fetchMonitors();
    }
  };

  const daysAgo = (d: string) => {
    const diff = now - new Date(d).getTime();
    return Math.max(0, Math.floor(diff / 86400000));
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-medium tracking-tight">Uptime Monitoring</h1>
          <p className="mt-1 text-sm text-muted-foreground">Monitor your subdomains and get notified on downtime.</p>
        </div>
        <Button size="sm" disabled={!allowed} onClick={() => setShowForm(!showForm)}>
          <Plus className="h-4 w-4" />
          Add Monitor
        </Button>
      </div>

      {!loading && !allowed && (
        <Card className="border-[#3186ff]/30 bg-[#edf4ff]/60 p-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <Lock className="mt-0.5 h-5 w-5 shrink-0 text-[#3186ff]" />
              <div>
                <p className="text-sm font-medium text-foreground">
                  Uptime Monitoring requires Silver (₹49/mo) or Gold (₹149/mo)
                </p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Upgrade to create automated HTTP monitors and downtime alerts (limit: {monitorLimit}).
                </p>
              </div>
            </div>
            <Link href="/dashboard/upgrade?plan=SILVER" className={buttonVariants({ variant: "primary", size: "sm" })}>
              Upgrade Plan
            </Link>
          </div>
        </Card>
      )}

      {showForm && (
        <Card className="space-y-4 p-5">
          <h2 className="text-sm font-medium">New Monitor</h2>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Subdomain</Label>
              <Select value={form.subdomainId} onValueChange={(v) => updateField("subdomainId", v)}>
                <SelectTrigger className={formErrors.subdomainId ? "border-danger" : ""}>
                  <SelectValue placeholder="Select subdomain" />
                </SelectTrigger>
                <SelectContent>
                  {subdomains.length === 0 ? (
                    <div className="p-2 text-sm text-muted-foreground">No subdomains found</div>
                  ) : (
                    subdomains.map((s) => (
                      <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>
                    ))
                  )}
                </SelectContent>
              </Select>
              {formErrors.subdomainId && <p className="text-xs text-danger">{formErrors.subdomainId}</p>}
            </div>
            <div className="space-y-1.5">
              <Label>Label</Label>
              <Input
                value={form.label}
                onChange={(e) => updateField("label", e.target.value)}
                placeholder="e.g. API Server"
                className={formErrors.label ? "border-danger" : ""}
              />
              {formErrors.label && <p className="text-xs text-danger">{formErrors.label}</p>}
            </div>
            <div className="space-y-1.5 md:col-span-2">
              <Label>URL to Monitor</Label>
              <Input
                value={form.url}
                onChange={(e) => updateField("url", e.target.value)}
                placeholder="https://your-subdomain.example.com"
                className={formErrors.url ? "border-danger" : ""}
              />
              {formErrors.url && <p className="text-xs text-danger">{formErrors.url}</p>}
            </div>
            <div className="space-y-1.5">
              <Label>Check Interval (minutes)</Label>
              <Input
                type="number"
                value={form.checkInterval}
                onChange={(e) => updateField("checkInterval", Number(e.target.value))}
                min={1}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Timeout (seconds)</Label>
              <Input
                type="number"
                value={form.timeout}
                onChange={(e) => updateField("timeout", Number(e.target.value))}
                min={5}
                max={120}
              />
            </div>
          </div>
          {createError && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-danger-muted px-3.5 py-2.5 text-sm text-danger">
              <span>{createError}</span>
              {upgradeUrl && (
                <Link href={upgradeUrl} className="font-medium underline underline-offset-2">
                  Upgrade Plan
                </Link>
              )}
            </div>
          )}
          <div className="flex gap-2 pt-2">
            <Button size="sm" onClick={handleCreate} disabled={creating}>
              {creating ? "Creating..." : "Create Monitor"}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setShowForm(false);
                setFormErrors({});
                setCreateError("");
              }}
            >
              Cancel
            </Button>
          </div>
        </Card>
      )}

      {loading ? (
        <LoadingState label="Loading monitors..." rows={3} />
      ) : monitors.length === 0 ? (
        <EmptyState
          icon={HeartPulse}
          title="No monitors yet"
          description="Add a monitor to start tracking endpoint uptime and response health."
        />
      ) : (
        <div className="space-y-3">
          {monitors.map((m) => {
            const isUp = m.lastStatus === "UP";
            const isDown = m.lastStatus === "DOWN";
            const isRunning = checkingId === m.id;
            return (
              <Card key={m.id} className="p-4">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="min-w-0 flex-1">
                    <div className="mb-1 flex items-center gap-2">
                      <span
                        className={`h-2 w-2 shrink-0 rounded-full ${
                          isUp ? "bg-success" : isDown ? "bg-danger" : "bg-muted-foreground/50"
                        }`}
                      />
                      <h3 className="truncate font-medium">{m.label}</h3>
                      <Badge variant={isUp ? "success" : isDown ? "destructive" : "outline"} className="text-[11px]">
                        {m.lastStatus || "UNKNOWN"}
                      </Badge>
                    </div>
                    <p className="truncate font-mono text-xs text-muted-foreground">{m.url}</p>
                    <div className="mt-2 flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
                      {m.subdomainName && <span>{m.subdomainName}</span>}
                      <span className="flex items-center gap-1 tabular-nums">
                        <Activity className="h-3 w-3" />
                        {m.uptimePercentage}% uptime
                      </span>
                      {m.lastCheckedAt && (
                        <span className="flex items-center gap-1 tabular-nums">
                          <Clock className="h-3 w-3" />
                          {daysAgo(m.lastCheckedAt)}d ago
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <Button
                      size="icon-sm"
                      variant="outline"
                      onClick={() => handleRunCheck(m.id)}
                      disabled={isRunning}
                      title="Run check"
                      aria-label="Run check"
                    >
                      <RefreshCw className={`h-4 w-4 ${isRunning ? "animate-spin" : ""}`} />
                    </Button>
                    <Button
                      size="icon-sm"
                      variant="outline"
                      onClick={() => handleEditOpen(m)}
                      title="Edit"
                      aria-label="Edit monitor"
                    >
                      <Pencil className="h-4 w-4" />
                    </Button>
                    <Button
                      size="icon-sm"
                      variant="outline"
                      onClick={() => handleToggle(m.id)}
                      title={m.isActive ? "Pause" : "Resume"}
                      aria-label={m.isActive ? "Pause monitor" : "Resume monitor"}
                    >
                      {m.isActive ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                    </Button>
                    <Button
                      size="icon-sm"
                      variant="outline"
                      className="border-danger/30 text-danger hover:bg-danger-muted hover:text-danger"
                      onClick={() => handleDelete(m.id)}
                      title="Delete"
                      aria-label="Delete monitor"
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <Dialog open={!!editingMonitor} onOpenChange={(o) => { if (!o) setEditingMonitor(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit Monitor</DialogTitle>
            <DialogDescription>Update the monitor configuration</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label>Label</Label>
              <Input value={editForm.label} onChange={(e) => setEditForm({ ...editForm, label: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <Label>URL</Label>
              <Input value={editForm.url} onChange={(e) => setEditForm({ ...editForm, url: e.target.value })} />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label>Check Interval (min)</Label>
                <Input
                  type="number"
                  value={editForm.checkInterval}
                  onChange={(e) => setEditForm({ ...editForm, checkInterval: Number(e.target.value) })}
                  min={1}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Timeout (sec)</Label>
                <Input
                  type="number"
                  value={editForm.timeout}
                  onChange={(e) => setEditForm({ ...editForm, timeout: Number(e.target.value) })}
                  min={5}
                  max={120}
                />
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setEditingMonitor(null)}>Cancel</Button>
            <Button onClick={handleEditSave} disabled={saving}>{saving ? "Saving..." : "Save"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
