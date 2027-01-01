"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { Copy, Check, Trash2, Plus, Pencil, Key } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { EmptyState, LoadingState } from "@/components/ui/state";

const SCOPE_OPTIONS = [
  { value: "subdomains:read", label: "Subdomains (Read)" },
  { value: "subdomains:write", label: "Subdomains (Read/Write)" },
  { value: "dns:read", label: "DNS Records (Read)" },
  { value: "dns:write", label: "DNS Records (Read/Write)" },
  { value: "webhooks:read", label: "Webhooks (Read)" },
  { value: "webhooks:write", label: "Webhooks (Read/Write)" },
];

interface ApiKey {
  id: string;
  name: string;
  key: string;
  scopes: string[];
  description: string;
  expiresAt: string | null;
  lastUsed: string | null;
  createdAt: string;
}

export default function ApiKeysPage() {
  const [keys, setKeys] = useState<ApiKey[]>([]);
  const [loading, setLoading] = useState(true);
  const [newKey, setNewKey] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [keyName, setKeyName] = useState("");
  const [keyDescription, setKeyDescription] = useState("");
  const [keyScopes, setKeyScopes] = useState<string[]>([]);
  const [keyExpiresAt, setKeyExpiresAt] = useState("");
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editScopes, setEditScopes] = useState<string[]>([]);
  const [copiedIndex, setCopiedIndex] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [upgradeUrl, setUpgradeUrl] = useState<string | null>(null);
  const [keyLimit, setKeyLimit] = useState<number | null>(null);
  const [planName, setPlanName] = useState<string | null>(null);

  const fetchKeys = useCallback(async () => {
    try {
      const res = await fetch("/api/api-keys");
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || `Failed to load Developer API Keys (${res.status})`);
        setUpgradeUrl(data.upgradeUrl ?? null);
        return;
      }
      setKeys(data.keys ?? []);
      if (typeof data.limit === "number") setKeyLimit(data.limit);
      if (typeof data.plan === "string") setPlanName(data.plan);
    } catch {
      setError("Failed to load Developer API Keys.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/api/api-keys")
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!active) return;
        if (!res.ok) {
          setError(data.error || `Failed to load Developer API Keys (${res.status})`);
          setUpgradeUrl(data.upgradeUrl ?? null);
          return;
        }
        setKeys(data.keys ?? []);
        if (typeof data.limit === "number") setKeyLimit(data.limit);
        if (typeof data.plan === "string") setPlanName(data.plan);
      })
      .catch(() => {
        if (active) setError("Failed to load Developer API Keys.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!keyName) return;
    setError("");
    setUpgradeUrl(null);

    try {
      const body: Record<string, unknown> = { name: keyName };
      if (keyDescription) body.description = keyDescription;
      if (keyScopes.length > 0) body.scopes = keyScopes;
      if (keyExpiresAt) body.expiresAt = new Date(keyExpiresAt).toISOString();

      const res = await fetch("/api/api-keys", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || `Failed to create API key (${res.status})`);
        setUpgradeUrl(data.upgradeUrl || (res.status === 429 || res.status === 403 ? "/dashboard/upgrade" : null));
        return;
      }

      setNewKey(data.key);
      setKeyName("");
      setKeyDescription("");
      setKeyScopes([]);
      setKeyExpiresAt("");
      setShowCreate(false);
      void fetchKeys();
    } catch {
      setError("Failed to create API key.");
    }
  };

  const handleUpdate = async (id: string) => {
    setError("");
    try {
      const res = await fetch(`/api/api-keys/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: editName, description: editDescription, scopes: editScopes }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error || `Failed to update API key (${res.status})`);
        return;
      }
      setEditingKey(null);
      void fetchKeys();
    } catch {
      setError("Failed to update API key.");
    }
  };

  const handleDelete = async (id: string) => {
    setError("");
    try {
      const res = await fetch(`/api/api-keys/${id}`, { method: "DELETE" });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error || `Failed to delete API key (${res.status})`);
        return;
      }
      void fetchKeys();
    } catch {
      setError("Failed to delete API key.");
    }
  };

  const toggleScope = (scope: string) => {
    setKeyScopes((prev) =>
      prev.includes(scope) ? prev.filter((s) => s !== scope) : [...prev, scope],
    );
  };

  const toggleEditScope = (scope: string) => {
    setEditScopes((prev) =>
      prev.includes(scope) ? prev.filter((s) => s !== scope) : [...prev, scope],
    );
  };

  const copyToClipboard = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedIndex(id);
    setTimeout(() => setCopiedIndex(null), 2000);
  };

  const isExpired = (expiresAt: string | null) =>
    expiresAt && new Date(expiresAt) < new Date();

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-medium tracking-tight text-foreground">API Keys</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Manage keys for programmatic access
            {keyLimit !== null && ` (${keys.length}/${keyLimit} used${planName ? ` on ${planName}` : ""})`}
          </p>
        </div>
        <Button
          variant="primary"
          size="sm"
          onClick={() => setShowCreate(!showCreate)}
        >
          <Plus className="h-4 w-4" /> Create Key
        </Button>
      </div>

      {error && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-danger-muted px-4 py-3 text-sm text-danger">
          <span>{error}</span>
          {upgradeUrl && (
            <Link href={upgradeUrl} className={buttonVariants({ variant: "primary", size: "sm" })}>
              Upgrade Plan
            </Link>
          )}
        </div>
      )}

      {showCreate && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">New API Key</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreate} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="key-name">Key Name</Label>
                <Input
                  id="key-name"
                  placeholder="e.g. Production CI/CD"
                  value={keyName}
                  onChange={(e) => setKeyName(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="key-desc">Description</Label>
                <textarea
                  id="key-desc"
                  placeholder="Optional description for this key"
                  value={keyDescription}
                  onChange={(e) => setKeyDescription(e.target.value)}
                  rows={2}
                  className="flex w-full rounded-xl border border-border-strong bg-input px-3.5 py-2 text-sm text-foreground placeholder:text-subtle-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
              </div>
              <div className="space-y-2">
                <Label>Scopes</Label>
                <div className="flex flex-wrap gap-2">
                  {SCOPE_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => toggleScope(opt.value)}
                      className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                        keyScopes.includes(opt.value)
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-border bg-surface text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                {keyScopes.length === 0 && (
                  <p className="text-xs text-subtle-foreground">
                    No scopes selected grants full access
                  </p>
                )}
              </div>
              <div className="space-y-2">
                <Label htmlFor="key-expires">Expires At (optional)</Label>
                <Input
                  id="key-expires"
                  type="datetime-local"
                  value={keyExpiresAt}
                  onChange={(e) => setKeyExpiresAt(e.target.value)}
                />
              </div>
              <div className="flex gap-2">
                <Button type="button" variant="secondary" size="sm" onClick={() => setShowCreate(false)}>
                  Cancel
                </Button>
                <Button type="submit" variant="primary" size="sm">
                  Generate
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      {newKey && (
        <Card className="border-warning/40 bg-warning-muted/40">
          <CardContent className="py-4">
            <p className="mb-2 text-sm font-medium text-warning">
              Copy this key now. It won&apos;t be shown again.
            </p>
            <div className="flex items-center gap-2">
              <code className="flex-1 overflow-x-auto rounded-xl border border-border bg-card px-3.5 py-2 font-mono text-sm text-foreground">
                {newKey}
              </code>
              <Button variant="secondary" size="sm" onClick={() => copyToClipboard(newKey, "new")}>
                {copiedIndex === "new" ? (
                  <Check className="h-4 w-4 text-success" />
                ) : (
                  <Copy className="h-4 w-4" />
                )}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {loading ? (
        <LoadingState label="Loading API keys..." rows={3} />
      ) : (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Your Keys</CardTitle>
          </CardHeader>
          <CardContent>
            {keys.length === 0 ? (
              <EmptyState
                icon={Key}
                title="No API keys yet"
                description="Create an API key to authenticate the SubDNS CLI or REST API."
                action={
                  <Button variant="primary" size="sm" onClick={() => setShowCreate(true)}>
                    <Plus className="h-4 w-4" /> Create Key
                  </Button>
                }
              />
            ) : (
              <div className="space-y-3">
                {keys.map((key) => (
                  <div
                    key={key.id}
                    className={`rounded-xl border px-4 py-3.5 ${
                      isExpired(key.expiresAt) ? "border-danger/30 bg-danger-muted/30" : "border-border"
                    }`}
                  >
                    {editingKey === key.id ? (
                      <div className="space-y-3">
                        <Input
                          value={editName}
                          onChange={(e) => setEditName(e.target.value)}
                          placeholder="Key name"
                        />
                        <textarea
                          value={editDescription}
                          onChange={(e) => setEditDescription(e.target.value)}
                          placeholder="Description"
                          rows={2}
                          className="flex w-full rounded-xl border border-border-strong bg-input px-3.5 py-2 text-sm text-foreground placeholder:text-subtle-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        />
                        <div className="space-y-2">
                          <Label>Scopes</Label>
                          <div className="flex flex-wrap gap-2">
                            {SCOPE_OPTIONS.map((opt) => (
                              <button
                                key={opt.value}
                                type="button"
                                onClick={() => toggleEditScope(opt.value)}
                                className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                                  editScopes.includes(opt.value)
                                    ? "border-primary bg-primary text-primary-foreground"
                                    : "border-border bg-surface text-muted-foreground hover:text-foreground"
                                }`}
                              >
                                {opt.label}
                              </button>
                            ))}
                          </div>
                        </div>
                        <div className="flex gap-2">
                          <Button variant="secondary" size="sm" onClick={() => setEditingKey(null)}>
                            Cancel
                          </Button>
                          <Button variant="primary" size="sm" onClick={() => handleUpdate(key.id)}>
                            Save
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="text-sm font-medium text-foreground">{key.name}</p>
                            {key.scopes.length > 0 && (
                              <Badge variant="outline">
                                {key.scopes.length} scope{key.scopes.length !== 1 ? "s" : ""}
                              </Badge>
                            )}
                            {isExpired(key.expiresAt) && (
                              <Badge variant="destructive">Expired</Badge>
                            )}
                          </div>
                          {key.description && (
                            <p className="mt-0.5 text-xs text-muted-foreground">{key.description}</p>
                          )}
                          <p className="mt-1 font-mono text-xs text-muted-foreground">{key.key}</p>
                          {key.scopes.length > 0 && (
                            <div className="mt-2 flex flex-wrap gap-1">
                              {key.scopes.map((s) => (
                                <Badge key={s} variant="info" className="font-mono text-[10px]">
                                  {s}
                                </Badge>
                              ))}
                            </div>
                          )}
                          <div className="mt-2 flex flex-wrap gap-3 text-xs text-subtle-foreground">
                            <span>
                              {key.lastUsed
                                ? `Last used: ${new Date(key.lastUsed).toLocaleDateString()}`
                                : "Never used"}
                            </span>
                            {key.expiresAt && (
                              <span>Expires: {new Date(key.expiresAt).toLocaleDateString()}</span>
                            )}
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <Button
                            variant="outline"
                            size="icon-sm"
                            aria-label="Edit key"
                            onClick={() => {
                              setEditingKey(key.id);
                              setEditName(key.name);
                              setEditDescription(key.description);
                              setEditScopes(key.scopes);
                            }}
                          >
                            <Pencil className="h-4 w-4" />
                          </Button>
                          <Button
                            variant="outline"
                            size="icon-sm"
                            className="border-danger/30 text-danger hover:bg-danger-muted hover:text-danger"
                            aria-label="Delete key"
                            onClick={() => handleDelete(key.id)}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
