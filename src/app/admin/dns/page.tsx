"use client";

import { useEffect, useState } from "react";
import { useSession } from "next-auth/react";
import { redirect } from "next/navigation";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { EmptyState, LoadingState } from "@/components/ui/state";
import { Plus, Globe, Trash2, Search, Pencil } from "lucide-react";
import { PUBLIC_RECORD_TYPES } from "@/lib/dns-validation";
import { DnsRecordFormModal } from "@/components/dns/dns-record-form-modal";
import type { DnsRecord as UiDnsRecord } from "@/components/dns/types";

type Subdomain = {
  id: string;
  name: string;
  domain: string;
};

type AdminDnsRecord = {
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
  cloudflare_id?: string | null;
  subdomain?: { name: string; domain: string; user_id: string } | null;
};

function toUiRecord(r: AdminDnsRecord): UiDnsRecord {
  return {
    id: r.id,
    type: r.type,
    name: r.name,
    content: r.content,
    ttl: r.ttl,
    priority: r.priority,
    proxied: r.proxied,
    comment: r.comment ?? null,
    data: r.data ?? null,
    status: r.status,
    cloudflareId: r.cloudflare_id ?? null,
    createdAt: r.created_at,
  };
}

export default function AdminDnsPage() {
  const { status } = useSession();
  const [records, setRecords] = useState<AdminDnsRecord[]>([]);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [subdomains, setSubdomains] = useState<Subdomain[]>([]);
  const [loading, setLoading] = useState(true);
  const [showAddModal, setShowAddModal] = useState(false);
  const [editingRecord, setEditingRecord] = useState<AdminDnsRecord | null>(null);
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

  const handleDeleteRecord = async (record: AdminDnsRecord) => {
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

  const filteredRecords = records.filter((r) => {
    const matchesSearch =
      !search ||
      r.name.toLowerCase().includes(search.toLowerCase()) ||
      r.content.toLowerCase().includes(search.toLowerCase()) ||
      r.type.toLowerCase().includes(search.toLowerCase());
    const matchesType = !typeFilter || r.type === typeFilter;
    return matchesSearch && matchesType;
  });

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
            setError("");
            setShowAddModal(true);
          }}
        >
          <Plus size={16} />
          New Record
        </Button>
      </div>

      {error && (
        <div className="flex items-center justify-between gap-3 rounded-2xl bg-danger-muted px-4 py-3 text-sm text-danger">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setError("")}
            className="text-xs font-medium underline underline-offset-2"
          >
            Dismiss
          </button>
        </div>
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
          className="h-10 w-full rounded-xl border border-border bg-card px-3 text-sm text-foreground sm:w-44"
        >
          <option value="">All types</option>
          {PUBLIC_RECORD_TYPES.map((t) => (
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
                            setError("");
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

      {showAddModal && subdomains.length > 0 && (
        <DnsRecordFormModal
          mode="add"
          open={showAddModal}
          onOpenChange={setShowAddModal}
          subdomainId={subdomains[0].id}
          subdomainName={subdomains[0].name}
          domain={subdomains[0].domain}
          adminSubdomains={subdomains}
          apiEndpoint="/api/admin/dns"
          onSaved={(saved) => {
            if (saved && typeof saved === "object") {
              setRecords((prev) => [saved as AdminDnsRecord, ...prev]);
            }
          }}
        />
      )}

      {editingRecord && (
        <DnsRecordFormModal
          mode="edit"
          open
          onOpenChange={(o) => {
            if (!o) setEditingRecord(null);
          }}
          subdomainId={editingRecord.subdomain_id}
          subdomainName={editingRecord.subdomain?.name || ""}
          domain={editingRecord.subdomain?.domain}
          record={toUiRecord(editingRecord)}
          apiEndpoint="/api/admin/dns"
          onSaved={(saved) => {
            if (saved && typeof saved === "object") {
              const upd = saved as AdminDnsRecord;
              setRecords((prev) => prev.map((r) => (r.id === upd.id ? upd : r)));
            }
            setEditingRecord(null);
          }}
        />
      )}
    </div>
  );
}
