"use client";

import { useEffect, useState } from "react";
import { useSession } from "next-auth/react";
import { redirect } from "next/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { EmptyState, LoadingState } from "@/components/ui/state";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Plus, Globe, Trash2, Search, Pencil } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  PHASE_1_RECORD_TYPES,
  isProxiableRecordType,
  parseCaaValue,
  parseSrvValue,
  unformatTxtFromCloudflare,
  validateDnsComment,
  validateDnsRecordInput,
} from "@/lib/dns-validation";

type Subdomain = {
  id: string;
  name: string;
  domain: string;
};

type DnsRecord = {
  id: string;
  type: string;
  name: string;
  content: string;
  ttl: number;
  priority: number | null;
  proxied: boolean;
  comment?: string | null;
  data?: Record<string, unknown> | null;
  status: string;
  created_at: string;
  subdomain_id: string;
  subdomain?: { name: string; domain: string; user_id: string } | null;
};

type FormFields = {
  subdomainId: string;
  type: string;
  name: string;
  content: string;
  ttl: string;
  priority: string;
  proxied: boolean;
  weight: string;
  port: string;
  target: string;
  tag: "issue" | "issuewild" | "iodef";
  flags: string;
  comment: string;
};

const RECORD_TYPES = PHASE_1_RECORD_TYPES;

const TYPE_HELP: Record<string, string> = {
  A: "Points a name to an IPv4 address",
  AAAA: "Points a name to an IPv6 address",
  CNAME: "Makes a name an alias of another hostname",
  MX: "Specifies mail exchange server and priority",
  TXT: "Holds text for verification, SPF, or DKIM (auto-split > 255B)",
  NS: "Delegates a child label to external nameservers",
  SRV: "Locates a service using _service._protocol",
  CAA: "Authorizes certificate authorities for issuance",
};

const initialForm: FormFields = {
  subdomainId: "",
  type: "A",
  name: "@",
  content: "",
  ttl: "1",
  priority: "10",
  proxied: false,
  weight: "1",
  port: "",
  target: "",
  tag: "issue",
  flags: "0",
  comment: "",
};

function buildPayloadContentAndData(type: string, fields: FormFields): {
  content: string;
  data?: Record<string, unknown>;
  priority?: number;
} {
  const upper = type.toUpperCase();
  switch (upper) {
    case "MX":
      return {
        content: fields.content.trim(),
        priority: fields.priority !== "" ? Number(fields.priority) : undefined,
      };
    case "SRV": {
      const p = Number(fields.priority || "10");
      const w = Number(fields.weight || "1");
      const port = Number(fields.port || "0");
      const target = fields.target.trim();
      return {
        content: `${p} ${w} ${port} ${target}`,
        priority: p,
        data: { priority: p, weight: w, port, target },
      };
    }
    case "CAA": {
      const flags = Number(fields.flags || "0");
      const tag = fields.tag;
      const val = fields.content.trim();
      return {
        content: `${flags} ${tag} "${val}"`,
        data: { flags, tag, value: val },
      };
    }
    default:
      return { content: fields.content.trim() };
  }
}

function toEditableAdminName(record: DnsRecord): string {
  const sub = record.subdomain?.name?.toLowerCase();
  const dom = record.subdomain?.domain?.toLowerCase();
  const clean = (record.name || "").trim().toLowerCase().replace(/\.+$/, "");
  if (!sub) return clean || "@";
  const base = dom ? `${sub}.${dom}` : sub;
  if (!clean || clean === sub || clean === base) return record.type === "NS" ? "" : "@";
  if (dom && clean.endsWith(`.${base}`)) return clean.slice(0, -(base.length + 1));
  if (clean.endsWith(`.${sub}`)) return clean.slice(0, -(sub.length + 1));
  return clean;
}

function recordToFormFields(record: DnsRecord): FormFields {
  const upper = record.type.toUpperCase();
  const srv =
    upper === "SRV"
      ? parseSrvValue(record.content || "", record.priority)
      : { ok: false as const };
  const caa =
    upper === "CAA" ? parseCaaValue(record.content || "") : { ok: false as const };

  return {
    subdomainId: record.subdomain_id,
    type: upper,
    name: toEditableAdminName(record),
    content:
      upper === "TXT"
        ? unformatTxtFromCloudflare(record.content || "")
        : upper === "CAA"
          ? String((record.data?.value as string) ?? (caa.ok ? caa.value : record.content))
          : record.content || "",
    ttl: String(record.ttl ?? 1),
    priority:
      upper === "SRV"
        ? String((record.data?.priority as number) ?? (srv.ok ? srv.priority : record.priority ?? 10))
        : String(record.priority ?? "10"),
    proxied: Boolean(record.proxied),
    weight: upper === "SRV" ? String((record.data?.weight as number) ?? (srv.ok ? srv.weight : 1)) : "1",
    port: upper === "SRV" ? String((record.data?.port as number) ?? (srv.ok ? srv.port : "")) : "",
    target: upper === "SRV" ? String((record.data?.target as string) ?? (srv.ok ? srv.target : "")) : "",
    tag:
      upper === "CAA"
        ? (((record.data?.tag as string) ?? (caa.ok ? caa.tag : "issue")) as "issue" | "issuewild" | "iodef")
        : "issue",
    flags: upper === "CAA" ? String((record.data?.flags as number) ?? (caa.ok ? caa.flags : 0)) : "0",
    comment: record.comment || "",
  };
}

export default function AdminDnsPage() {
  const { status } = useSession();
  const [records, setRecords] = useState<DnsRecord[]>([]);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [subdomains, setSubdomains] = useState<Subdomain[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [editingRecord, setEditingRecord] = useState<DnsRecord | null>(null);
  const [form, setForm] = useState<FormFields>(initialForm);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("");

  useEffect(() => {
    if (status === "unauthenticated") redirect("/auth/login");
    if (status !== "authenticated") return;
    let active = true;

    Promise.all([fetch("/api/admin/dns"), fetch("/api/admin/subdomains")])
      .then(async ([recordsRes, subsRes]) => {
        if (!recordsRes.ok || !subsRes.ok) throw new Error("Failed");
        const recs = await recordsRes.json();
        const subs: Subdomain[] = await subsRes.json();
        if (!active) return;
        setRecords(recs);
        setSubdomains(subs);
        if (subs.length > 0) {
          setForm((f) => (f.subdomainId ? f : { ...f, subdomainId: subs[0].id }));
        }
      })
      .catch(() => {
        if (active) redirect("/auth/login");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [status]);

  const updateField = (key: keyof FormFields, value: string | boolean) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const resetForm = () => {
    setForm({ ...initialForm, subdomainId: subdomains[0]?.id || "" });
    setError("");
  };

  const selectedSubdomain = subdomains.find((s) => s.id === form.subdomainId) ?? editingRecord?.subdomain ?? null;

  const resolveAdminApiName = (fields: FormFields) => {
    const sub = subdomains.find((s) => s.id === fields.subdomainId) ?? editingRecord?.subdomain;
    const subName = sub?.name || "";
    const clean = fields.name.trim();
    if (!clean || clean === "@") return subName || undefined;
    return clean;
  };

  const formValidation = (() => {
    if (!form.subdomainId && !editingRecord) {
      return { valid: false, error: "Please select a subdomain" };
    }
    const cleanName = form.name.trim();
    if (form.type === "NS" && (!cleanName || cleanName === "@")) {
      return { valid: false, error: "NS records require a child name (not @)" };
    }
    if (form.type === "SRV" && !cleanName) {
      return { valid: false, error: "SRV name must begin with _service._protocol" };
    }
    if (form.type === "MX" && (form.priority.trim() === "" || !/^\d+$/.test(form.priority.trim()))) {
      return { valid: false, error: "MX priority is required (0–65535)" };
    }
    const built = buildPayloadContentAndData(form.type, form);
    const valCheck = validateDnsRecordInput(form.type, built.content, {
      priority: built.priority ?? null,
      data: built.data ?? null,
      name: resolveAdminApiName(form) || null,
    });
    if (!valCheck.valid) return valCheck;
    const cCheck = validateDnsComment(form.comment);
    if (!cCheck.valid) return { valid: false, error: cCheck.error };
    return valCheck;
  })();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");

    if (!formValidation.valid) {
      setError(formValidation.error || "Invalid DNS record fields");
      return;
    }

    const built = buildPayloadContentAndData(form.type, form);
    const canProxyCurrent = isProxiableRecordType(form.type);
    const effectiveProxied = canProxyCurrent ? form.proxied : false;
    const effectiveTtl = effectiveProxied ? 1 : (parseInt(form.ttl, 10) || 1);

    setSaving(true);
    try {
      const isEdit = Boolean(editingRecord);
      const body: Record<string, unknown> = {
        ...(isEdit ? { id: editingRecord!.id } : { subdomainId: form.subdomainId, type: form.type }),
        name: resolveAdminApiName(form),
        content: built.content,
        ...(built.data ? { data: built.data } : {}),
        ...(built.priority !== undefined ? { priority: built.priority } : {}),
        ttl: effectiveTtl,
        proxied: effectiveProxied,
        comment: form.comment.trim() || null,
      };

      const res = await fetch("/api/admin/dns", {
        method: isEdit ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error || `Failed to ${isEdit ? "update" : "create"} record (${res.status})`);
        return;
      }

      const data = await res.json();
      if (isEdit) {
        setRecords((prev) => prev.map((r) => (r.id === editingRecord!.id ? data.record : r)));
        setEditingRecord(null);
      } else {
        setRecords((prev) => [data.record, ...prev]);
        setShowForm(false);
      }
      resetForm();
    } catch {
      setError("Failed to save DNS record");
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteRecord = async (record: DnsRecord) => {
    if (!window.confirm(`Delete ${record.type} record "${record.name}"?`)) {
      return;
    }
    setDeletingId(record.id);
    setError("");
    try {
      const res = await fetch(`/api/admin/dns?id=${encodeURIComponent(record.id)}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error || `Failed to delete record (${res.status})`);
        return;
      }
      setRecords((prev) => prev.filter((item) => item.id !== record.id));
    } catch {
      setError("Failed to delete DNS record");
    } finally {
      setDeletingId(null);
    }
  };

  const subdomainLabel = (s: Subdomain) => `${s.name}.${s.domain}`;

  const filteredRecords = records.filter((r) => {
    const matchesSearch =
      !search ||
      r.name.toLowerCase().includes(search.toLowerCase()) ||
      r.content.toLowerCase().includes(search.toLowerCase()) ||
      r.type.toLowerCase().includes(search.toLowerCase());
    const matchesType = !typeFilter || r.type === typeFilter;
    return matchesSearch && matchesType;
  });

  const typeFields = (() => {
    switch (form.type) {
      case "A":
        return (
          <div>
            <Label>IPv4 Address</Label>
            <Input
              placeholder="192.0.2.1"
              value={form.content}
              onChange={(e) => updateField("content", e.target.value)}
              required
            />
          </div>
        );
      case "AAAA":
        return (
          <div>
            <Label>IPv6 Address</Label>
            <Input
              placeholder="2001:db8::1"
              value={form.content}
              onChange={(e) => updateField("content", e.target.value)}
              required
            />
          </div>
        );
      case "CNAME":
        return (
          <div>
            <Label>Target</Label>
            <Input
              placeholder="target.example.com"
              value={form.content}
              onChange={(e) => updateField("content", e.target.value)}
              required
            />
          </div>
        );
      case "MX":
        return (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <Label>Mail server</Label>
              <Input
                placeholder="mx1.example.com"
                value={form.content}
                onChange={(e) => updateField("content", e.target.value)}
                required
              />
            </div>
            <div>
              <Label>Priority (0–65535)</Label>
              <Input
                type="number"
                min={0}
                max={65535}
                placeholder="10"
                value={form.priority}
                onChange={(e) => updateField("priority", e.target.value)}
                required
              />
            </div>
          </div>
        );
      case "NS":
        return (
          <div>
            <Label>Nameserver</Label>
            <Input
              placeholder="ns1.example.com"
              value={form.content}
              onChange={(e) => updateField("content", e.target.value)}
              required
            />
          </div>
        );
      case "TXT":
        return (
          <div>
            <Label>Content</Label>
            <textarea
              rows={3}
              placeholder="v=spf1 include:_spf.example.com ~all"
              value={form.content}
              onChange={(e) => updateField("content", e.target.value)}
              className="flex min-h-[76px] w-full rounded-xl border border-border-strong bg-input px-3.5 py-2 font-mono text-sm text-foreground"
              required
            />
          </div>
        );
      case "SRV":
        return (
          <>
            <div className="grid grid-cols-3 gap-4">
              <div>
                <Label>Priority</Label>
                <Input
                  type="number"
                  min={0}
                  max={65535}
                  placeholder="10"
                  value={form.priority}
                  onChange={(e) => updateField("priority", e.target.value)}
                  required
                />
              </div>
              <div>
                <Label>Weight</Label>
                <Input
                  type="number"
                  min={0}
                  max={65535}
                  placeholder="1"
                  value={form.weight}
                  onChange={(e) => updateField("weight", e.target.value)}
                  required
                />
              </div>
              <div>
                <Label>Port</Label>
                <Input
                  type="number"
                  min={1}
                  max={65535}
                  placeholder="5060"
                  value={form.port}
                  onChange={(e) => updateField("port", e.target.value)}
                  required
                />
              </div>
            </div>
            <div>
              <Label>Target</Label>
              <Input
                placeholder="sip.example.com"
                value={form.target}
                onChange={(e) => updateField("target", e.target.value)}
                required
              />
            </div>
          </>
        );
      case "CAA":
        return (
          <>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label>Flags (0–255)</Label>
                <Input
                  type="number"
                  min={0}
                  max={255}
                  placeholder="0"
                  value={form.flags}
                  onChange={(e) => updateField("flags", e.target.value)}
                />
              </div>
              <div>
                <Label>Tag</Label>
                <Select
                  value={form.tag}
                  onValueChange={(v) => updateField("tag", v)}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="issue">issue</SelectItem>
                    <SelectItem value="issuewild">issuewild</SelectItem>
                    <SelectItem value="iodef">iodef</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div>
              <Label>{form.tag === "iodef" ? "Reporting email or URL" : "CA domain name"}</Label>
              <Input
                placeholder={form.tag === "iodef" ? "mailto:security@example.com" : "letsencrypt.org"}
                value={form.content}
                onChange={(e) => updateField("content", e.target.value)}
                required
              />
            </div>
          </>
        );
      default:
        return (
          <div>
            <Label>Content</Label>
            <Input
              placeholder="Record value"
              value={form.content}
              onChange={(e) => updateField("content", e.target.value)}
              required
            />
          </div>
        );
    }
  })();

  const canProxy = isProxiableRecordType(form.type);
  const fullNamePreview = (() => {
    if (!selectedSubdomain) return form.name || "@";
    const base = `${selectedSubdomain.name}.${selectedSubdomain.domain}`;
    const clean = form.name.trim().replace(/\.+$/, "");
    if (!clean || clean === "@" || clean === selectedSubdomain.name || clean === base) return base;
    if (clean.endsWith(`.${base}`)) return clean;
    return `${clean}.${base}`;
  })();

  if (status === "loading" || loading) {
    return <LoadingState label="Loading DNS records..." rows={5} />;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-medium tracking-tight">DNS Records</h1>
          <p className="mt-1 text-sm text-muted-foreground">Manage all DNS records across subdomains</p>
        </div>
        <Button
          size="sm"
          variant="primary"
          onClick={() => {
            setShowForm(!showForm);
            resetForm();
          }}
        >
          <Plus size={16} />
          New Record
        </Button>
      </div>

      {showForm && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Create DNS Record</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label>Record Type</Label>
                  <Select value={form.type} onValueChange={(v) => updateField("type", v)}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {RECORD_TYPES.map((t) => (
                        <SelectItem key={t} value={t}>
                          {t}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <p className="text-xs text-muted-foreground">{TYPE_HELP[form.type]}</p>
                </div>
                <div className="space-y-1.5">
                  <Label>Subdomain</Label>
                  <Select value={form.subdomainId} onValueChange={(v) => updateField("subdomainId", v)}>
                    <SelectTrigger>
                      <SelectValue placeholder="Select subdomain" />
                    </SelectTrigger>
                    <SelectContent>
                      {subdomains.map((s) => (
                        <SelectItem key={s.id} value={s.id}>
                          {subdomainLabel(s)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="space-y-1.5">
                <Label>
                  Name {form.type === "SRV" ? "(e.g. _sip._tcp)" : form.type === "NS" ? "(child name only)" : "(@ = subdomain root)"}
                </Label>
                <Input
                  placeholder={form.type === "SRV" ? "_sip._tcp" : form.type === "NS" ? "sub" : "Use @ for root"}
                  value={form.name}
                  onChange={(e) => updateField("name", e.target.value)}
                />
                <p className="text-xs text-muted-foreground">
                  Full hostname: <span className="font-mono text-foreground">{fullNamePreview}</span>
                </p>
              </div>

              {typeFields}

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label>TTL (seconds)</Label>
                  <Select
                    value={canProxy && form.proxied ? "1" : form.ttl}
                    onValueChange={(v) => updateField("ttl", v)}
                    disabled={canProxy && form.proxied}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="1">Auto</SelectItem>
                      <SelectItem value="120">2 min</SelectItem>
                      <SelectItem value="300">5 min</SelectItem>
                      <SelectItem value="600">10 min</SelectItem>
                      <SelectItem value="1800">30 min</SelectItem>
                      <SelectItem value="3600">1 hour</SelectItem>
                      <SelectItem value="7200">2 hours</SelectItem>
                      <SelectItem value="86400">24 hours</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                {canProxy && (
                  <div className="flex items-end pb-2">
                    <div className="flex items-center gap-3">
                      <Switch
                        id="proxied"
                        checked={form.proxied}
                        onCheckedChange={(v) => {
                          updateField("proxied", v);
                          if (v) updateField("ttl", "1");
                        }}
                      />
                      <Label htmlFor="proxied" className="cursor-pointer">
                        Proxy (Cloudflare CDN)
                      </Label>
                    </div>
                  </div>
                )}
              </div>

              <div className="space-y-1.5">
                <Label>Comment (optional, max 100 chars)</Label>
                <Input
                  maxLength={100}
                  placeholder="Enter reference comment..."
                  value={form.comment}
                  onChange={(e) => updateField("comment", e.target.value)}
                />
              </div>

              {error && <p className="text-sm text-danger">{error}</p>}

              <div className="flex gap-2">
                <Button type="submit" variant="primary" size="sm" disabled={saving || !formValidation.valid}>
                  {saving ? "Saving..." : "Save"}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setShowForm(false);
                    resetForm();
                  }}
                >
                  Cancel
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Search records..."
            className="pl-9"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <select
          aria-label="Filter by record type"
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          className="h-10 w-full rounded-xl border border-border bg-card px-3 text-sm text-foreground sm:w-40"
        >
          <option value="">All types</option>
          {RECORD_TYPES.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
      </div>

      {filteredRecords.length === 0 ? (
        <EmptyState
          icon={Globe}
          title={records.length === 0 ? "No DNS records found" : "No matching records"}
          description={
            records.length === 0
              ? "DNS records created by users or admins will appear here."
              : "Try adjusting your search query or record type filter."
          }
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border bg-surface-subtle/50 text-left text-xs uppercase text-muted-foreground">
                  <th className="px-4 py-3 font-medium">Type</th>
                  <th className="px-4 py-3 font-medium">Name</th>
                  <th className="px-4 py-3 font-medium">Content</th>
                  <th className="px-4 py-3 font-medium">Subdomain</th>
                  <th className="px-4 py-3 font-medium">TTL</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filteredRecords.map((r) => (
                  <tr key={r.id} className="hover:bg-surface-subtle/50">
                    <td className="px-4 py-3">
                      <Badge variant="outline" className="font-mono">
                        {r.type}
                      </Badge>
                    </td>
                    <td className="max-w-[200px] truncate px-4 py-3 font-mono text-xs">{r.name}</td>
                    <td className="max-w-[250px] truncate px-4 py-3 font-mono text-xs text-muted-foreground">
                      {r.content}
                    </td>
                    <td className="px-4 py-3 text-xs text-muted-foreground">
                      {r.subdomain ? `${r.subdomain.name}.${r.subdomain.domain}` : "—"}
                    </td>
                    <td className="px-4 py-3 text-xs text-muted-foreground tabular-nums">
                      {r.ttl === 1 ? "Auto" : `${r.ttl}s`}
                    </td>
                    <td className="px-4 py-3">
                      <Badge variant={r.status === "ACTIVE" ? "success" : "outline"}>{r.status}</Badge>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setShowForm(false);
                            setError("");
                            setForm(recordToFormFields(r));
                            setEditingRecord(r);
                          }}
                          className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border border-border-strong bg-card text-foreground transition-colors hover:bg-surface-subtle"
                          title="Edit record"
                          aria-label="Edit record"
                        >
                          <Pencil size={14} />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteRecord(r)}
                          disabled={deletingId === r.id}
                          className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border border-border-strong bg-card text-danger transition-colors hover:bg-danger-muted disabled:opacity-40"
                          title="Delete record"
                          aria-label="Delete record"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {editingRecord && (
        <Dialog open onOpenChange={(o) => { if (!o) { setEditingRecord(null); resetForm(); } }}>
          <DialogContent className="max-w-xl">
            <DialogHeader>
              <DialogTitle>Edit DNS Record</DialogTitle>
            </DialogHeader>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label>Record Type</Label>
                  <Input value={form.type} disabled className="font-mono" />
                </div>
                <div className="space-y-1.5">
                  <Label>Name</Label>
                  <Input
                    value={form.name}
                    onChange={(e) => updateField("name", e.target.value)}
                    className="font-mono"
                  />
                </div>
              </div>
              {typeFields}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label>TTL</Label>
                  <Select
                    value={canProxy && form.proxied ? "1" : form.ttl}
                    onValueChange={(v) => updateField("ttl", v)}
                    disabled={canProxy && form.proxied}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="1">Auto</SelectItem>
                      <SelectItem value="120">2 min</SelectItem>
                      <SelectItem value="300">5 min</SelectItem>
                      <SelectItem value="600">10 min</SelectItem>
                      <SelectItem value="1800">30 min</SelectItem>
                      <SelectItem value="3600">1 hour</SelectItem>
                      <SelectItem value="7200">2 hours</SelectItem>
                      <SelectItem value="86400">24 hours</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                {canProxy && (
                  <div className="flex items-end pb-2">
                    <div className="flex items-center gap-3">
                      <Switch
                        id="admin-edit-proxied"
                        checked={form.proxied}
                        onCheckedChange={(v) => {
                          updateField("proxied", v);
                          if (v) updateField("ttl", "1");
                        }}
                      />
                      <Label htmlFor="admin-edit-proxied" className="cursor-pointer">
                        Proxy (Cloudflare CDN)
                      </Label>
                    </div>
                  </div>
                )}
              </div>
              <div className="space-y-1.5">
                <Label>Comment (optional, max 100 chars)</Label>
                <Input
                  maxLength={100}
                  value={form.comment}
                  onChange={(e) => updateField("comment", e.target.value)}
                />
              </div>
              {error && <p className="text-sm text-danger">{error}</p>}
              <div className="flex gap-2">
                <Button type="submit" variant="primary" size="sm" disabled={saving || !formValidation.valid}>
                  {saving ? "Saving..." : "Save"}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setEditingRecord(null);
                    resetForm();
                  }}
                >
                  Cancel
                </Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
