"use client";

import { useSession } from "next-auth/react";
import { redirect } from "next/navigation";
import { useEffect, useState, useCallback } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { EmptyState, LoadingState } from "@/components/ui/state";
import Link from "next/link";
import { Globe, Plus, Loader2, CheckCircle, XCircle, Trash2, RefreshCw, Lock } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";

interface CustomDomain {
  id: string;
  domain: string;
  subdomainName: string | null;
  verificationToken: string;
  verificationStatus: "PENDING" | "VERIFIED" | "FAILED";
  sslStatus: "PENDING" | "ACTIVE" | "FAILED";
  createdAt: string;
}

interface SubdomainOption {
  id: string;
  name: string;
}

export default function CustomDomainsPage() {
  const { status: authStatus } = useSession();
  const [domains, setDomains] = useState<CustomDomain[]>([]);
  const [allowed, setAllowed] = useState(true);
  const [domainLimit, setDomainLimit] = useState(0);
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const [newDomain, setNewDomain] = useState("");
  const [selectedSubdomain, setSelectedSubdomain] = useState("");
  const [subdomains, setSubdomains] = useState<SubdomainOption[]>([]);
  const [showAddForm, setShowAddForm] = useState(false);
  const [verifyingId, setVerifyingId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [upgradeUrl, setUpgradeUrl] = useState<string | null>(null);

  const fetchDomains = useCallback(async () => {
    try {
      const res = await fetch("/api/custom-domains");
      if (res.ok) {
        const data = await res.json();
        setDomains(data.data || []);
        setAllowed(data.allowed !== false);
        setDomainLimit(data.limit ?? 0);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (authStatus !== "authenticated") return;
    let active = true;
    Promise.all([fetch("/api/custom-domains"), fetch("/api/subdomains")])
      .then(async ([domRes, subRes]) => {
        if (!active) return;
        if (domRes.ok) {
          const data = await domRes.json();
          if (active) {
            setDomains(data.data || []);
            setAllowed(data.allowed !== false);
            setDomainLimit(data.limit ?? 0);
          }
        }
        if (subRes.ok) {
          const data = await subRes.json();
          if (active) {
            setSubdomains(
              (data.subdomains || []).map((s: { id: string; name: string; domain: string }) => ({
                id: s.id,
                name: `${s.name}.${s.domain}`,
              })),
            );
          }
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [authStatus]);

  async function handleAdd() {
    if (!newDomain.trim()) return;
    setError("");
    setUpgradeUrl(null);
    setAdding(true);
    try {
      const res = await fetch("/api/custom-domains", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          domain: newDomain.trim(),
          subdomainId: selectedSubdomain || null,
        }),
      });
      if (res.ok) {
        setNewDomain("");
        setSelectedSubdomain("");
        setShowAddForm(false);
        await fetchDomains();
      } else {
        const data = await res.json().catch(() => ({}));
        setError(data.error || `Failed to add custom domain (${res.status})`);
        setUpgradeUrl(data.upgradeUrl || (res.status === 429 || res.status === 403 ? "/dashboard/upgrade" : null));
      }
    } finally {
      setAdding(false);
    }
  }

  async function handleVerify(id: string) {
    setError("");
    setVerifyingId(id);
    try {
      const res = await fetch(`/api/custom-domains/${id}/verify`, {
        method: "POST",
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error || `Verification failed (${res.status})`);
      }
      await fetchDomains();
    } finally {
      setVerifyingId(null);
    }
  }

  async function handleDelete(id: string) {
    if (!confirm("Delete this custom domain?")) return;
    const res = await fetch(`/api/custom-domains/${id}`, {
      method: "DELETE",
    });
    if (res.ok) {
      await fetchDomains();
    }
  }

  if (authStatus === "unauthenticated") redirect("/auth/login");

  const statusIcon = (status: string) => {
    switch (status) {
      case "VERIFIED":
        return <CheckCircle className="h-4 w-4 text-success" />;
      case "FAILED":
        return <XCircle className="h-4 w-4 text-danger" />;
      default:
        return <Loader2 className="h-4 w-4 animate-spin text-warning" />;
    }
  };

  if (authStatus === "loading") {
    return <LoadingState label="Loading custom domains..." rows={3} />;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-medium tracking-tight text-foreground">Custom Domains</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Bring your own domain and point it to your SubDNS records
          </p>
        </div>
        <Button
          variant="primary"
          size="sm"
          disabled={!allowed}
          onClick={() => setShowAddForm(!showAddForm)}
        >
          <Plus className="h-4 w-4" />
          Add Domain
        </Button>
      </div>

      {!loading && !allowed && (
        <Card className="border-[#3186ff]/30 bg-[#edf4ff]/60">
          <CardContent className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <Lock className="mt-0.5 h-5 w-5 shrink-0 text-[#3186ff]" />
              <div>
                <p className="text-sm font-medium text-foreground">
                  Custom Domains require Silver (₹49/mo) or Gold (₹149/mo)
                </p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Your current plan does not include Bring-Your-Own-Domain (limit: {domainLimit}).
                </p>
              </div>
            </div>
            <Link href="/dashboard/upgrade?plan=SILVER" className={buttonVariants({ variant: "primary", size: "sm" })}>
              Upgrade Plan
            </Link>
          </CardContent>
        </Card>
      )}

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

      {showAddForm && (
        <Card>
          <CardContent className="p-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
              <div className="flex-1 space-y-1.5">
                <Label htmlFor="custom-domain-input">Domain</Label>
                <Input
                  id="custom-domain-input"
                  placeholder="example.com"
                  value={newDomain}
                  onChange={(e) => setNewDomain(e.target.value)}
                />
              </div>
              <div className="flex-1 space-y-1.5">
                <Label htmlFor="custom-domain-sub">Link to Subdomain (optional)</Label>
                <select
                  id="custom-domain-sub"
                  className="flex h-10 w-full rounded-xl border border-border-strong bg-input px-3.5 py-2 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  value={selectedSubdomain}
                  onChange={(e) => setSelectedSubdomain(e.target.value)}
                >
                  <option value="">None</option>
                  {subdomains.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
              <Button
                variant="primary"
                size="md"
                onClick={handleAdd}
                disabled={adding || !newDomain.trim()}
              >
                {adding ? <Loader2 className="h-4 w-4 animate-spin" /> : "Add"}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {loading ? (
        <LoadingState label="Loading domains..." rows={3} />
      ) : domains.length === 0 ? (
        <EmptyState
          icon={Globe}
          title="No custom domains yet"
          description="Add a domain you own and verify ownership via a TXT record."
          action={
            <Button variant="primary" size="sm" onClick={() => setShowAddForm(true)}>
              Add your first domain
            </Button>
          }
        />
      ) : (
        <div className="space-y-3">
          {domains.map((d) => (
            <Card key={d.id}>
              <CardHeader className="pb-2">
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1">
                    <CardTitle className="text-base">{d.domain}</CardTitle>
                    {d.subdomainName && (
                      <div className="text-xs text-muted-foreground">
                        Linked to: {d.subdomainName}
                      </div>
                    )}
                  </div>
                  <Badge
                    variant={
                      d.verificationStatus === "VERIFIED"
                        ? "success"
                        : d.verificationStatus === "FAILED"
                          ? "destructive"
                          : "warning"
                    }
                    className="gap-1.5"
                  >
                    {statusIcon(d.verificationStatus)}
                    {d.verificationStatus}
                  </Badge>
                </div>
              </CardHeader>
              <CardContent>
                <div className="flex flex-wrap items-center gap-2">
                  {d.verificationStatus === "PENDING" && (
                    <>
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() => handleVerify(d.id)}
                        disabled={verifyingId === d.id}
                      >
                        {verifyingId === d.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <RefreshCw className="h-3.5 w-3.5" />
                        )}
                        Verify
                      </Button>
                      <code className="rounded-xl border border-border bg-surface px-3 py-1 font-mono text-xs text-foreground">
                        TXT: {d.verificationToken}
                      </code>
                    </>
                  )}
                  <Button
                    variant="outline"
                    size="icon-sm"
                    className="border-danger/30 text-danger hover:bg-danger-muted hover:text-danger"
                    onClick={() => handleDelete(d.id)}
                    aria-label="Delete domain"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
