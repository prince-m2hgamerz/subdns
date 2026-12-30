"use client";

import { useEffect, useState } from "react";
import { useSession } from "next-auth/react";
import { redirect } from "next/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { EmptyState, LoadingState } from "@/components/ui/state";
import { Plus, Trash2, Server, ArrowUp, ArrowDown, Check } from "lucide-react";

type Domain = {
  id: string;
  domain: string;
  zoneId: string;
  isActive: boolean;
  isDefault: boolean;
  sortOrder: number;
  createdAt: string;
};

export default function AdminDomainsPage() {
  const { status } = useSession();
  const [domains, setDomains] = useState<Domain[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [formDomain, setFormDomain] = useState("");
  const [formZoneId, setFormZoneId] = useState("");
  const [formActive, setFormActive] = useState(true);
  const [formDefault, setFormDefault] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [updating, setUpdating] = useState<string | null>(null);

  useEffect(() => {
    if (status === "unauthenticated") redirect("/auth/login");
    if (status !== "authenticated") return;
    let active = true;

    fetch("/api/admin/domains")
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error("Failed"))))
      .then((data) => {
        if (active) setDomains(data);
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

  const addDomain = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formDomain.trim()) return;
    setSaving(true);
    try {
      const res = await fetch("/api/admin/domains", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          domain: formDomain.trim(),
          cloudflareZoneId: formZoneId.trim(),
          active: formActive,
          default: formDefault,
        }),
      });
      if (!res.ok) throw new Error("Failed to create");
      const created: Domain = await res.json();
      setDomains((prev) => [...prev, created]);
      setShowForm(false);
      setFormDomain("");
      setFormZoneId("");
      setFormActive(true);
      setFormDefault(false);
    } finally {
      setSaving(false);
    }
  };

  const deleteDomain = async (id: string) => {
    if (!confirm("Delete this root domain?")) return;
    setDeleting(id);
    try {
      const res = await fetch(`/api/admin/domains/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Failed to delete");
      setDomains((prev) => prev.filter((d) => d.id !== id));
    } finally {
      setDeleting(null);
    }
  };

  const updateDomain = async (id: string, updates: Record<string, unknown>) => {
    setUpdating(id);
    try {
      const res = await fetch(`/api/admin/domains/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(updates),
      });
      if (!res.ok) throw new Error("Failed to update");
      const updated: Domain = await res.json();
      setDomains((prev) => prev.map((d) => (d.id === id ? updated : d)));
    } finally {
      setUpdating(null);
    }
  };

  const moveUp = (index: number) => {
    if (index <= 0) return;
    const prev = domains[index - 1];
    const curr = domains[index];
    const prevOrder = prev.sortOrder ?? 0;
    const currOrder = curr.sortOrder ?? 0;
    updateDomain(curr.id, { sortOrder: prevOrder - 1 });
    updateDomain(prev.id, { sortOrder: currOrder + 1 });
    const updated = [...domains];
    updated[index] = prev;
    updated[index - 1] = curr;
    setDomains(updated);
  };

  const moveDown = (index: number) => {
    if (index >= domains.length - 1) return;
    const next = domains[index + 1];
    const curr = domains[index];
    const nextOrder = next.sortOrder ?? 0;
    const currOrder = curr.sortOrder ?? 0;
    updateDomain(curr.id, { sortOrder: nextOrder + 1 });
    updateDomain(next.id, { sortOrder: currOrder - 1 });
    const updated = [...domains];
    updated[index] = next;
    updated[index + 1] = curr;
    setDomains(updated);
  };

  const setAsDefault = async (id: string) => {
    const currentDefault = domains.find((d) => d.isDefault);
    const ops: Promise<void>[] = [];
    if (currentDefault && currentDefault.id !== id) {
      ops.push(updateDomain(currentDefault.id, { isDefault: false }));
    }
    ops.push(updateDomain(id, { isDefault: true }));
    await Promise.all(ops);
    setDomains((prev) => prev.map((d) => ({ ...d, isDefault: d.id === id })));
  };

  if (status === "loading" || loading) {
    return <LoadingState label="Loading root domains..." rows={3} />;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-medium tracking-tight">Domains</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Manage root domains available for subdomain registration
          </p>
        </div>
        <Button size="sm" variant="primary" onClick={() => setShowForm(!showForm)}>
          <Plus size={16} />
          Add Domain
        </Button>
      </div>

      {showForm && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">New Root Domain</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={addDomain} className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="domain-name">Domain</Label>
                <Input
                  id="domain-name"
                  placeholder="example.com"
                  value={formDomain}
                  onChange={(e) => setFormDomain(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="zone-id">Cloudflare Zone ID</Label>
                <Input
                  id="zone-id"
                  placeholder="Optional zone identifier"
                  value={formZoneId}
                  onChange={(e) => setFormZoneId(e.target.value)}
                />
              </div>
              <div className="flex items-center gap-4">
                <label className="flex cursor-pointer items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={formActive}
                    onChange={(e) => setFormActive(e.target.checked)}
                    className="h-4 w-4 rounded border-border accent-primary"
                  />
                  Active
                </label>
                <label className="flex cursor-pointer items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={formDefault}
                    onChange={(e) => setFormDefault(e.target.checked)}
                    className="h-4 w-4 rounded border-border accent-primary"
                  />
                  Default
                </label>
              </div>
              <div className="flex gap-2">
                <Button type="submit" variant="primary" size="sm" disabled={saving}>
                  {saving ? "Saving..." : "Create Domain"}
                </Button>
                <Button type="button" variant="ghost" size="sm" onClick={() => setShowForm(false)}>
                  Cancel
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      {domains.length === 0 ? (
        <EmptyState
          icon={Server}
          title="No root domains configured"
          description="Add a root domain to let users register subdomains under it."
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {domains.map((domain, idx) => (
            <Card key={domain.id} className="group relative">
              <CardHeader className="pb-3 pr-10">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <div className="flex flex-col gap-0.5">
                      <button
                        type="button"
                        onClick={() => moveUp(idx)}
                        disabled={updating !== null || idx === 0}
                        className="cursor-pointer leading-none text-muted-foreground hover:text-foreground disabled:cursor-not-allowed disabled:opacity-25"
                        title="Move up"
                        aria-label="Move domain up"
                      >
                        <ArrowUp size={12} />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveDown(idx)}
                        disabled={updating !== null || idx === domains.length - 1}
                        className="cursor-pointer leading-none text-muted-foreground hover:text-foreground disabled:cursor-not-allowed disabled:opacity-25"
                        title="Move down"
                        aria-label="Move domain down"
                      >
                        <ArrowDown size={12} />
                      </button>
                    </div>
                    <CardTitle className="font-mono text-base">{domain.domain}</CardTitle>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setAsDefault(domain.id)}
                      disabled={updating !== null}
                      className="cursor-pointer"
                      title={domain.isDefault ? "Default domain" : "Set as default"}
                    >
                      {domain.isDefault ? (
                        <Badge variant="primary" className="gap-1">
                          <Check size={10} />
                          Default
                        </Badge>
                      ) : (
                        <Badge variant="outline" className="hover:border-border-strong">
                          Set Default
                        </Badge>
                      )}
                    </button>
                    <Badge variant={domain.isActive ? "success" : "outline"}>
                      {domain.isActive ? "Active" : "Inactive"}
                    </Badge>
                  </div>
                </div>
              </CardHeader>
              <CardContent>
                <div className="space-y-1.5 text-sm">
                  <p>
                    <span className="text-muted-foreground">Zone ID: </span>
                    <span className="font-mono text-xs">{domain.zoneId || "—"}</span>
                  </p>
                  <p>
                    <span className="text-muted-foreground">Added: </span>
                    {new Date(domain.createdAt).toLocaleDateString()}
                  </p>
                </div>
              </CardContent>
              <button
                type="button"
                onClick={() => deleteDomain(domain.id)}
                disabled={deleting === domain.id}
                className="absolute right-3 top-3 inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border border-border-strong bg-card text-danger transition-colors hover:bg-danger-muted"
                title="Delete domain"
                aria-label="Delete domain"
              >
                <Trash2 size={14} />
              </button>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
