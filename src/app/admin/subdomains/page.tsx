"use client";

import { Suspense, useEffect, useState } from "react";
import { useSession } from "next-auth/react";
import { redirect, useRouter, useSearchParams } from "next/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { LoadingState } from "@/components/ui/state";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";

type KYCInfo = {
  fullName: string;
  phone: string;
  address: string;
  purpose: string;
  status: string;
  verifiedAt: string | null;
};

type Subdomain = {
  id: string;
  name: string;
  domain: string;
  fullDomain: string;
  status: "ACTIVE" | "SUSPENDED" | "PENDING";
  createdAt: string;
  _count: { dnsRecords: number };
  user: { id: string; name: string | null; email: string };
  kyc: KYCInfo | null;
};

type StatusCounts = { total: number; active: number; suspended: number; pending: number };

const statusVariant: Record<string, "success" | "destructive" | "warning" | "default"> = {
  ACTIVE: "success",
  SUSPENDED: "destructive",
  PENDING: "warning",
};

const statusOptions: Subdomain["status"][] = ["ACTIVE", "SUSPENDED", "PENDING"];

const kycStatusVariant: Record<string, "success" | "destructive" | "warning" | "outline"> = {
  APPROVED: "success",
  REJECTED: "destructive",
  PENDING: "warning",
};

function AdminSubdomainsContent() {
  const { status: authStatus } = useSession();
  const router = useRouter();
  const searchParams = useSearchParams();
  const userIdFilter = searchParams.get("userId") ?? "";
  const [subdomains, setSubdomains] = useState<Subdomain[]>([]);
  const [counts, setCounts] = useState<StatusCounts>({ total: 0, active: 0, suspended: 0, pending: 0 });
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string>("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [editModal, setEditModal] = useState<{ id: string; status: Subdomain["status"] } | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState<string | null>(null);

  useEffect(() => {
    if (authStatus === "unauthenticated") redirect("/auth/login");
    if (authStatus !== "authenticated") return;
    let active = true;

    const params = new URLSearchParams();
    if (search) params.set("search", search);
    if (statusFilter !== "ALL") params.set("status", statusFilter);
    if (userIdFilter) params.set("userId", userIdFilter);

    fetch(`/api/admin/subdomains?${params.toString()}`)
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error("Failed"))))
      .then((data) => {
        if (!active) return;
        setSubdomains(data.subdomains ?? data);
        setCounts(data.counts ?? { total: data.length ?? 0, active: 0, suspended: 0, pending: 0 });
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
  }, [authStatus, search, statusFilter, userIdFilter]);

  const updateStatus = async () => {
    if (!editModal) return;
    setActionLoading(editModal.id);
    setActionError("");
    try {
      const res = await fetch(`/api/admin/subdomains/${editModal.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: editModal.status }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setActionError(data.error || `Failed to update status (${res.status})`);
        return;
      }
      const data: Subdomain = await res.json();
      setSubdomains((prev) => prev.map((s) => (s.id === editModal.id ? data : s)));
      setEditModal(null);
    } finally {
      setActionLoading(null);
    }
  };

  const restoreSubdomain = async (id: string) => {
    setActionLoading(id);
    setActionError("");
    try {
      const res = await fetch(`/api/admin/subdomains/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "restore", status: "ACTIVE" }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setActionError(data.error || `Failed to restore subdomain (${res.status})`);
        return;
      }
      const data: Subdomain = await res.json();
      setSubdomains((prev) => prev.map((s) => (s.id === id ? data : s)));
    } finally {
      setActionLoading(null);
    }
  };

  const deleteSubdomain = async (id: string) => {
    setActionLoading(id);
    setActionError("");
    try {
      const res = await fetch(`/api/admin/subdomains/${id}`, { method: "DELETE" });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setActionError(data.error || `Failed to delete subdomain (${res.status})`);
        return;
      }
      setSubdomains((prev) => prev.filter((s) => s.id !== id));
      setDeleteConfirm(null);
    } finally {
      setActionLoading(null);
    }
  };

  if (authStatus === "loading" || loading) {
    return <LoadingState label="Loading subdomains..." rows={5} />;
  }

  const statItems: Array<{
    label: string;
    count: number;
    variant: "default" | "success" | "destructive" | "warning";
  }> = [
    { label: "Total", count: counts.total, variant: "default" },
    { label: "Active", count: counts.active, variant: "success" },
    { label: "Suspended", count: counts.suspended, variant: "destructive" },
    { label: "Pending", count: counts.pending, variant: "warning" },
  ];

  const editingSubdomain = editModal ? subdomains.find((s) => s.id === editModal.id) : null;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-medium tracking-tight">Subdomains</h1>
        <p className="mt-1 text-sm text-muted-foreground tabular-nums">{counts.total} total subdomains</p>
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

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {statItems.map((s) => (
          <Card key={s.label}>
            <CardContent className="flex items-center justify-between p-4">
              <span className="text-sm text-muted-foreground">{s.label}</span>
              <Badge variant={s.variant} className="tabular-nums">
                {s.count}
              </Badge>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <CardTitle className="text-base">All Subdomains</CardTitle>
              {userIdFilter && (
                <button
                  type="button"
                  onClick={() => router.replace("/admin/subdomains")}
                  className="inline-flex items-center gap-1.5 rounded-full bg-accent-muted px-2.5 py-0.5 text-xs font-medium text-accent transition-colors hover:bg-accent/15"
                >
                  <span>User: {userIdFilter.slice(0, 8)}...</span>
                  <span aria-hidden="true">×</span>
                </button>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Input
                placeholder="Search subdomains..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full sm:w-56"
              />
              <select
                aria-label="Filter by status"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="h-10 rounded-xl border border-border bg-card px-3 text-sm text-foreground"
              >
                <option value="ALL">All Statuses</option>
                <option value="ACTIVE">Active</option>
                <option value="SUSPENDED">Suspended</option>
                <option value="PENDING">Pending</option>
              </select>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs uppercase text-muted-foreground">
                  <th className="px-3 py-2.5 font-medium">Subdomain</th>
                  <th className="px-3 py-2.5 font-medium">User</th>
                  <th className="px-3 py-2.5 font-medium">Domain</th>
                  <th className="px-3 py-2.5 font-medium">KYC</th>
                  <th className="px-3 py-2.5 font-medium">Status</th>
                  <th className="px-3 py-2.5 font-medium">DNS Records</th>
                  <th className="px-3 py-2.5 font-medium">Created</th>
                  <th className="px-3 py-2.5 font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {subdomains.map((s) => (
                  <tr key={s.id} className="hover:bg-surface-subtle/50">
                    <td className="px-3 py-3 font-mono text-xs">{s.fullDomain}</td>
                    <td className="px-3 py-3 text-xs">{s.user?.email || "—"}</td>
                    <td className="px-3 py-3 font-mono text-xs">{s.domain}</td>
                    <td className="px-3 py-3">
                      {s.kyc ? (
                        <Badge variant={kycStatusVariant[s.kyc.status] ?? "outline"}>{s.kyc.status}</Badge>
                      ) : (
                        <span className="text-xs text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="px-3 py-3">
                      <Badge variant={statusVariant[s.status] ?? "default"}>{s.status}</Badge>
                    </td>
                    <td className="px-3 py-3 tabular-nums">{s._count?.dnsRecords ?? 0}</td>
                    <td className="px-3 py-3 text-xs text-muted-foreground">
                      {new Date(s.createdAt).toLocaleDateString()}
                    </td>
                    <td className="px-3 py-3">
                      <div className="flex items-center gap-1.5">
                        {s.status === "SUSPENDED" && (
                          <Button
                            variant="outline"
                            size="sm"
                            className="border-success/40 text-success hover:bg-success-muted"
                            disabled={actionLoading === s.id}
                            onClick={() => restoreSubdomain(s.id)}
                          >
                            Restore
                          </Button>
                        )}
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={actionLoading === s.id}
                          onClick={() => setEditModal({ id: s.id, status: s.status })}
                        >
                          Edit
                        </Button>
                        {deleteConfirm === s.id ? (
                          <div className="flex items-center gap-1">
                            <Button
                              variant="destructive"
                              size="sm"
                              disabled={actionLoading === s.id}
                              onClick={() => deleteSubdomain(s.id)}
                            >
                              Confirm
                            </Button>
                            <Button variant="outline" size="sm" onClick={() => setDeleteConfirm(null)}>
                              Cancel
                            </Button>
                          </div>
                        ) : (
                          <Button
                            variant="destructive"
                            size="sm"
                            disabled={actionLoading === s.id}
                            onClick={() => setDeleteConfirm(s.id)}
                          >
                            Delete
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
                {subdomains.length === 0 && (
                  <tr>
                    <td colSpan={8} className="py-12 text-center text-sm text-muted-foreground">
                      No subdomains found.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      <Dialog open={!!editModal} onOpenChange={(o) => { if (!o) setEditModal(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit Subdomain Status</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            {editingSubdomain?.kyc && (
              <div className="space-y-2 rounded-2xl border border-border bg-surface-subtle p-3.5 text-xs">
                <p className="text-sm font-medium">Identity Verification</p>
                <div className="flex justify-between gap-4">
                  <span className="text-muted-foreground">Full Name</span>
                  <span>{editingSubdomain.kyc.fullName}</span>
                </div>
                <div className="flex justify-between gap-4">
                  <span className="text-muted-foreground">Phone</span>
                  <span>{editingSubdomain.kyc.phone}</span>
                </div>
                <div className="flex justify-between gap-4">
                  <span className="text-muted-foreground">Address</span>
                  <span>{editingSubdomain.kyc.address}</span>
                </div>
                <div className="flex justify-between gap-4">
                  <span className="text-muted-foreground">Purpose</span>
                  <span>{editingSubdomain.kyc.purpose}</span>
                </div>
                <div className="flex items-center justify-between gap-4">
                  <span className="text-muted-foreground">Status</span>
                  <Badge variant={kycStatusVariant[editingSubdomain.kyc.status] ?? "outline"}>
                    {editingSubdomain.kyc.status}
                  </Badge>
                </div>
                {editingSubdomain.kyc.verifiedAt && (
                  <div className="flex justify-between gap-4">
                    <span className="text-muted-foreground">Verified At</span>
                    <span>{new Date(editingSubdomain.kyc.verifiedAt).toLocaleDateString()}</span>
                  </div>
                )}
              </div>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="sub-status">Status</Label>
              <select
                id="sub-status"
                value={editModal?.status ?? "ACTIVE"}
                onChange={(e) =>
                  editModal && setEditModal({ ...editModal, status: e.target.value as Subdomain["status"] })
                }
                className="h-10 w-full rounded-xl border border-border bg-card px-3 text-sm text-foreground"
              >
                {statusOptions.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditModal(null)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              onClick={updateStatus}
              disabled={!editModal || actionLoading === editModal.id}
            >
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default function AdminSubdomainsPage() {
  return (
    <Suspense fallback={<LoadingState label="Loading subdomains..." />}>
      <AdminSubdomainsContent />
    </Suspense>
  );
}
