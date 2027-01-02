"use client";

import { useState, useEffect } from "react";
import { Clock, RefreshCw, Trash2, ShieldCheck, AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { EmptyState, LoadingState } from "@/components/ui/state";

interface StaleRecordItem {
  id: string;
  subdomainId: string;
  fqdn: string;
  type: string;
  content: string;
  managedBySubdns: boolean;
  adoptedAt: string | null;
  lastSeenAt: string | null;
  leaseExpiresAt: string | null;
  staleWarnDays: number | null;
  autoDeleteStale: boolean;
  leaseStatus: "fresh" | "warning" | "expired" | "permanent";
  status: string;
}

const LEASE_BADGE: Record<
  StaleRecordItem["leaseStatus"],
  { label: string; variant: "default" | "success" | "warning" | "destructive" | "info" | "outline" }
> = {
  fresh: { label: "Fresh Lease", variant: "success" },
  warning: { label: "Stale Warning", variant: "warning" },
  expired: { label: "Lease Expired", variant: "destructive" },
  permanent: { label: "Permanent", variant: "outline" },
};

export default function StaleRecordsPage() {
  const [records, setRecords] = useState<StaleRecordItem[]>([]);
  const [filter, setFilter] = useState<"all" | "attention" | "leased">("all");
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const fetchRecords = async () => {
    try {
      const res = await fetch("/api/dns/stale");
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || `Failed to load DNS leases (${res.status})`);
        return;
      }
      setRecords(data.records || []);
    } catch {
      setError("Failed to load DNS record leases.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let active = true;
    fetch("/api/dns/stale")
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!active) return;
        if (!res.ok) {
          setError(data.error || `Failed to load DNS leases (${res.status})`);
          return;
        }
        setRecords(data.records || []);
      })
      .catch(() => {
        if (active) setError("Failed to load DNS record leases.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleAction = async (
    action: "heartbeat" | "delete",
    recordIds: string[],
    opts?: { leaseDays?: number; autoDeleteStale?: boolean },
  ) => {
    setError("");
    setNotice("");
    setBusyId(recordIds.length === 1 ? recordIds[0] : "bulk");
    try {
      const res = await fetch("/api/dns/stale", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          recordIds,
          ...(opts?.leaseDays ? { leaseDays: opts.leaseDays } : {}),
          ...(opts?.autoDeleteStale !== undefined
            ? { autoDeleteStale: opts.autoDeleteStale }
            : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || `Action failed (${res.status})`);
        return;
      }
      setNotice(
        action === "heartbeat"
          ? `Refreshed heartbeat & extended lease on ${data.updated ?? recordIds.length} record(s).`
          : `Deleted ${data.deleted ?? recordIds.length} stale DNS record(s).`,
      );
      await fetchRecords();
    } catch {
      setError("Failed to update record lease.");
    } finally {
      setBusyId(null);
    }
  };

  const filtered = records.filter((r) => {
    if (filter === "attention") return r.leaseStatus === "warning" || r.leaseStatus === "expired";
    if (filter === "leased") return r.leaseStatus !== "permanent";
    return true;
  });

  const staleIds = records
    .filter((r) => r.leaseStatus === "warning" || r.leaseStatus === "expired")
    .map((r) => r.id);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-medium tracking-tight text-foreground">
            Record Leases &amp; Stale Cleanup
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Track SubDNS record ownership, DDNS last-seen heartbeats, and expiring ephemeral leases
          </p>
        </div>
        {staleIds.length > 0 && (
          <Button
            variant="secondary"
            size="sm"
            disabled={busyId === "bulk"}
            onClick={() => handleAction("delete", staleIds)}
          >
            <Trash2 className="h-4 w-4 text-danger" /> Clean Up {staleIds.length} Stale Record(s)
          </Button>
        )}
      </div>

      {error && (
        <div className="rounded-2xl bg-danger-muted px-4 py-3 text-sm text-danger">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-2xl border border-success/30 bg-success-muted/40 px-4 py-3 text-sm text-success">
          {notice}
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {(
          [
            { id: "all", label: `All Records (${records.length})` },
            {
              id: "attention",
              label: `Stale / Expired (${staleIds.length})`,
            },
            {
              id: "leased",
              label: `Active Leases (${records.filter((r) => r.leaseStatus !== "permanent").length})`,
            },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setFilter(tab.id)}
            className={`rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors ${
              filter === tab.id
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border bg-surface text-muted-foreground hover:text-foreground"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {loading ? (
        <LoadingState label="Loading DNS ownership & lease inventory..." rows={4} />
      ) : (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Tracked DNS Records</CardTitle>
          </CardHeader>
          <CardContent>
            {filtered.length === 0 ? (
              <EmptyState
                icon={Clock}
                title="No matching DNS records"
                description="All DDNS and leased staging records show last-seen timestamps and ownership status here."
              />
            ) : (
              <div className="space-y-3">
                {filtered.map((rec) => {
                  const badge = LEASE_BADGE[rec.leaseStatus];
                  const isBusy = busyId === rec.id;
                  return (
                    <div
                      key={rec.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border px-4 py-3"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-sm font-medium text-foreground">
                            {rec.fqdn}
                          </span>
                          <Badge variant="outline" className="font-mono text-[10px]">
                            {rec.type}
                          </Badge>
                          <Badge variant={badge.variant}>{badge.label}</Badge>
                          <Badge variant="outline" className="text-[10px]">
                            <ShieldCheck className="mr-1 h-3 w-3 text-success" />
                            {rec.adoptedAt ? "Adopted" : rec.managedBySubdns ? "SubDNS Owned" : "Unmanaged"}
                          </Badge>
                          {rec.autoDeleteStale && (
                            <Badge variant="warning" className="text-[10px]">
                              <AlertTriangle className="mr-1 h-3 w-3" /> Auto-Reap On
                            </Badge>
                          )}
                        </div>
                        <p className="truncate font-mono text-xs text-muted-foreground">
                          Target: {rec.content}
                        </p>
                        <div className="flex flex-wrap gap-3 text-xs text-subtle-foreground">
                          <span>
                            Last seen:{" "}
                            {rec.lastSeenAt ? new Date(rec.lastSeenAt).toLocaleString() : "Never"}
                          </span>
                          {rec.leaseExpiresAt && (
                            <span>
                              Lease expires: {new Date(rec.leaseExpiresAt).toLocaleString()}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={isBusy}
                          onClick={() => handleAction("heartbeat", [rec.id], { leaseDays: 7 })}
                        >
                          <RefreshCw className="h-3.5 w-3.5" /> Ping (+7d)
                        </Button>
                        <Button
                          variant="outline"
                          size="icon-sm"
                          className="border-danger/30 text-danger hover:bg-danger-muted hover:text-danger"
                          aria-label="Delete record"
                          disabled={isBusy}
                          onClick={() => handleAction("delete", [rec.id])}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
