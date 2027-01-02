"use client";

import { useState, useEffect, useCallback } from "react";
import { useRouter, useParams } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, Trash2, Globe, Download, Server, ExternalLink, FileCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/state";
import { toast } from "@/components/ui/use-toast";
import { AddRecordForm } from "@/components/dns/add-record-form";
import { DnsRecordRow } from "@/components/dns/dns-record-row";
import { PlatformSetupPanel } from "@/components/dns/platform-setup-panel";
import type { DomainVerification, Subdomain } from "@/components/dns/types";

export default function SubdomainDetailPage() {
  const router = useRouter();
  const params = useParams();
  const id = params.id as string;

  const [subdomain, setSubdomain] = useState<Subdomain | null>(null);
  const [verifications, setVerifications] = useState<DomainVerification[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [actionError, setActionError] = useState("");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [deletingSubdomain, setDeletingSubdomain] = useState(false);
  const [downloading, setDownloading] = useState(false);

  const toggleSelect = (recordId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(recordId)) next.delete(recordId);
      else next.add(recordId);
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (!subdomain) return;
    if (selectedIds.size === subdomain.dnsRecords.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(subdomain.dnsRecords.map((r) => r.id)));
    }
  };

  const fetchSubdomain = useCallback(async () => {
    try {
      const [subRes, verRes] = await Promise.all([
        fetch(`/api/subdomains/${id}`),
        fetch(`/api/subdomains/${id}/verifications`),
      ]);
      if (!subRes.ok) throw new Error("Not found");
      const data = await subRes.json();
      setSubdomain(data.subdomain);
      if (verRes.ok) {
        const verData = await verRes.json().catch(() => ({}));
        setVerifications(Array.isArray(verData.verifications) ? verData.verifications : []);
      }
    } catch {
      setError("Failed to load subdomain");
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    let active = true;
    Promise.all([
      fetch(`/api/subdomains/${id}`).then((res) => (res.ok ? res.json() : Promise.reject(new Error("Not found")))),
      fetch(`/api/subdomains/${id}/verifications`)
        .then((res) => (res.ok ? res.json() : { verifications: [] }))
        .catch(() => ({ verifications: [] })),
    ])
      .then(([data, verData]) => {
        if (!active) return;
        setSubdomain(data.subdomain);
        setVerifications(Array.isArray(verData?.verifications) ? verData.verifications : []);
      })
      .catch(() => {
        if (active) setError("Failed to load subdomain");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [id]);

  const handleBulkDelete = async () => {
    if (selectedIds.size === 0) return;
    if (!confirm(`Delete ${selectedIds.size} selected DNS record${selectedIds.size > 1 ? "s" : ""}?`)) return;

    setBulkDeleting(true);
    setActionError("");
    try {
      const res = await fetch("/api/dns/bulk-delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: Array.from(selectedIds) }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || `Failed to delete selected records (${res.status})`);
      }
      setSelectedIds(new Set());
      toast({ title: "Selected records deleted", variant: "success" });
      await fetchSubdomain();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to delete selected records";
      setActionError(msg);
      toast({ title: "Delete failed", description: msg, variant: "destructive" });
    } finally {
      setBulkDeleting(false);
    }
  };

  const exportZone = () => {
    if (!subdomain) return;
    const lines: string[] = [
      "; SubDNS Zone Export",
      `; Domain: ${subdomain.name}.${subdomain.domain}`,
      `; Generated: ${new Date().toISOString()}`,
      `; Records: ${subdomain.dnsRecords.length}`,
      "",
    ];
    for (const r of subdomain.dnsRecords) {
      const fqdn = r.name || `${subdomain.name}.${subdomain.domain}`;
      const ttl = r.ttl ?? 3600;
      const extras = r.priority ? `${r.priority} ` : "";
      const proxiedTag = r.proxied ? " ; proxied" : "";
      lines.push(`${fqdn}. ${ttl} IN ${r.type} ${extras}${r.content}${proxiedTag}`);
    }
    const blob = new Blob([lines.join("\n")], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${subdomain.name}.${subdomain.domain}.zone.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDeleteSubdomain = async () => {
    if (!confirm("Delete this subdomain and all its DNS records?")) return;
    setDeletingSubdomain(true);
    setActionError("");
    try {
      const res = await fetch(`/api/subdomains/${id}`, { method: "DELETE" });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || `Failed to delete subdomain (${res.status})`);
      }
      toast({ title: "Subdomain deleted", variant: "success" });
      router.push("/dashboard/subdomains");
      router.refresh();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to delete subdomain";
      setActionError(msg);
      toast({ title: "Delete failed", description: msg, variant: "destructive" });
    } finally {
      setDeletingSubdomain(false);
    }
  };

  const handleDownloadOwnershipCert = async () => {
    setDownloading(true);
    setActionError("");
    try {
      const res = await fetch(`/api/subdomains/${id}/ownership-certificate`);
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || `Failed to generate certificate (${res.status})`);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `ownership-${subdomain?.name}.${subdomain?.domain}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to download certificate";
      setActionError(msg);
      toast({ title: "Download failed", description: msg, variant: "destructive" });
    } finally {
      setDownloading(false);
    }
  };

  if (loading) {
    return <LoadingState label="Loading subdomain..." rows={5} />;
  }

  if (error || !subdomain) {
    return (
      <div className="space-y-4">
        <Link href="/dashboard/subdomains">
          <Button variant="ghost" size="sm">
            <ArrowLeft className="h-4 w-4" /> Back
          </Button>
        </Link>
        <ErrorState
          title="Subdomain unavailable"
          description={error || "Subdomain not found"}
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Link href="/dashboard/subdomains">
            <Button variant="ghost" size="icon-sm" aria-label="Back to subdomains">
              <ArrowLeft className="h-4 w-4" />
            </Button>
          </Link>
          <div>
            <h1 className="text-xl font-medium tracking-tight text-foreground">
              {subdomain.name}.{subdomain.domain}
            </h1>
            <p className="font-mono text-xs text-muted-foreground">{subdomain.target}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={subdomain.status === "ACTIVE" ? "success" : "outline"}>
            {subdomain.status}
          </Badge>
          {subdomain.proxied && <Badge variant="outline">Proxied</Badge>}
          <Badge variant={subdomain.dnsMode === "DELEGATED" ? "info" : "outline"}>
            <Server className="mr-1 h-3 w-3" />
            {subdomain.dnsMode}
          </Badge>
          <Button variant="secondary" size="sm" onClick={exportZone}>
            <Download className="h-4 w-4" /> Export
          </Button>
          <Button variant="destructive" size="sm" onClick={handleDeleteSubdomain} disabled={deletingSubdomain}>
            <Trash2 className="h-4 w-4" /> {deletingSubdomain ? "Deleting..." : "Delete"}
          </Button>
        </div>
      </div>

      {actionError && (
        <div className="flex items-center justify-between gap-3 rounded-2xl bg-danger-muted px-4 py-3 text-sm text-danger">
          <span>{actionError}</span>
          <button
            type="button"
            onClick={() => setActionError("")}
            className="text-xs font-medium underline underline-offset-2"
          >
            Dismiss
          </button>
        </div>
      )}

      {subdomain.dnsMode === "DELEGATED" && subdomain.nameservers && subdomain.nameservers.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <ExternalLink className="h-4 w-4" /> Delegated Nameservers
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="mb-3 text-sm text-muted-foreground">
              DNS is managed externally. Point your domain&apos;s nameservers to:
            </p>
            <div className="space-y-2">
              {subdomain.nameservers.map((ns, i) => (
                <div key={i} className="rounded-xl border border-border bg-surface px-3.5 py-2.5 font-mono text-sm">
                  {ns}
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {subdomain.dnsMode === "STANDARD" && (
        <>
          <PlatformSetupPanel
            subdomainId={id}
            subdomainName={subdomain.name}
            domain={subdomain.domain}
            existingRecords={subdomain.dnsRecords}
            verifications={verifications}
            onChanged={fetchSubdomain}
          />

          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-3">
              <CardTitle className="flex items-center gap-2 text-base">
                <Globe className="h-4 w-4" /> DNS Records
              </CardTitle>
              <AddRecordForm
                subdomainId={id}
                subdomainName={subdomain.name}
                domain={subdomain.domain}
                existingRecords={subdomain.dnsRecords}
                onAdded={fetchSubdomain}
              />
            </CardHeader>
            <CardContent className="p-0">
              {subdomain.dnsRecords.length === 0 ? (
                <div className="p-6">
                  <EmptyState
                    icon={Globe}
                    title="No DNS records yet"
                    description="Add your first A, AAAA, CNAME, or TXT record above."
                  />
                </div>
              ) : (
                <div>
                  {selectedIds.size > 0 && (
                    <div className="flex flex-wrap items-center gap-2 border-b border-border bg-surface px-5 py-3">
                      <Button variant="destructive" size="sm" onClick={handleBulkDelete} disabled={bulkDeleting}>
                        {bulkDeleting ? "Deleting..." : `Delete Selected (${selectedIds.size})`}
                      </Button>
                      <Button variant="secondary" size="sm" onClick={() => setSelectedIds(new Set())}>
                        Clear Selection
                      </Button>
                    </div>
                  )}
                  <div className="flex items-center gap-3 border-b border-border bg-surface px-5 py-2.5 text-xs font-medium text-muted-foreground">
                    <Checkbox
                      checked={subdomain.dnsRecords.length > 0 && selectedIds.size === subdomain.dnsRecords.length}
                      onCheckedChange={toggleSelectAll}
                    />
                    <span>Select all</span>
                  </div>
                  {subdomain.dnsRecords.map((record) => (
                    <DnsRecordRow
                      key={record.id}
                      record={record}
                      subdomainName={subdomain.name}
                      domain={`${subdomain.name}.${subdomain.domain}`}
                      rootDomain={subdomain.domain}
                      existingRecords={subdomain.dnsRecords}
                      selected={selectedIds.has(record.id)}
                      onToggleSelect={toggleSelect}
                      onEdit={fetchSubdomain}
                      onDelete={fetchSubdomain}
                    />
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <FileCheck className="h-4 w-4" /> Ownership Certificate
          </CardTitle>
        </CardHeader>
        <CardContent>
          <p className="mb-4 text-sm text-muted-foreground">
            Download a signed document proving you own this subdomain. Contains the subdomain details and a verification signature.
          </p>
          <Button
            variant="secondary"
            size="sm"
            onClick={handleDownloadOwnershipCert}
            disabled={downloading}
          >
            <Download className="h-4 w-4" /> {downloading ? "Generating..." : "Download Certificate"}
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
