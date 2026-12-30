"use client";

import { useEffect, useState, useCallback } from "react";
import { useSession } from "next-auth/react";
import { redirect } from "next/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { LoadingState, EmptyState } from "@/components/ui/state";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { CheckCircle2, XCircle, RotateCcw, UserCheck, Eye } from "lucide-react";

interface KycRecord {
  id: string;
  userId: string;
  fullName: string;
  dateOfBirth: string;
  address: string;
  phone: string | null;
  purpose: string | null;
  idType: string | null;
  idNumber: string | null;
  status: "pending" | "verified" | "rejected";
  rejectionReason: string | null;
  verifiedAt: string | null;
  createdAt: string;
  user: { id: string; name: string | null; email: string; plan: string } | null;
}

interface KycCounts {
  total: number;
  pending: number;
  verified: number;
  rejected: number;
}

const statusBadgeVariant: Record<
  KycRecord["status"],
  "warning" | "success" | "destructive"
> = {
  pending: "warning",
  verified: "success",
  rejected: "destructive",
};

export default function AdminKycPage() {
  const { status: authStatus } = useSession();
  const [records, setRecords] = useState<KycRecord[]>([]);
  const [counts, setCounts] = useState<KycCounts>({
    total: 0,
    pending: 0,
    verified: 0,
    rejected: 0,
  });
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [search, setSearch] = useState("");
  const [actingId, setActingId] = useState<string | null>(null);
  const [detailRecord, setDetailRecord] = useState<KycRecord | null>(null);
  const [rejectModal, setRejectModal] = useState<KycRecord | null>(null);
  const [rejectionReason, setRejectionReason] = useState("");

  const fetchKyc = useCallback(async () => {
    const params = new URLSearchParams();
    if (statusFilter !== "all") params.set("status", statusFilter);
    if (search.trim()) params.set("search", search.trim());

    const res = await fetch(`/api/admin/kyc?${params.toString()}`);
    if (!res.ok) throw new Error("Failed");
    const data = (await res.json()) as {
      verifications: KycRecord[];
      counts: KycCounts;
    };
    setRecords(data.verifications ?? []);
    setCounts(
      data.counts ?? { total: 0, pending: 0, verified: 0, rejected: 0 },
    );
  }, [statusFilter, search]);

  useEffect(() => {
    if (authStatus === "unauthenticated") redirect("/auth/login");
    if (authStatus !== "authenticated") return;
    let active = true;

    const params = new URLSearchParams();
    if (statusFilter !== "all") params.set("status", statusFilter);
    if (search.trim()) params.set("search", search.trim());

    fetch(`/api/admin/kyc?${params.toString()}`)
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error("Failed"))))
      .then((data: { verifications: KycRecord[]; counts: KycCounts }) => {
        if (!active) return;
        setRecords(data.verifications ?? []);
        setCounts(
          data.counts ?? { total: 0, pending: 0, verified: 0, rejected: 0 },
        );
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
  }, [authStatus, statusFilter, search]);

  const handleAction = async (
    id: string,
    action: "verify" | "reject" | "reset",
    reason?: string,
  ) => {
    setActingId(id);
    try {
      const res = await fetch("/api/admin/kyc", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, action, rejectionReason: reason }),
      });
      if (res.ok) {
        await fetchKyc();
        setRejectModal(null);
        setRejectionReason("");
      }
    } finally {
      setActingId(null);
    }
  };

  if (loading || authStatus === "loading") {
    return <LoadingState label="Loading KYC verifications..." rows={4} />;
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-medium tracking-tight">KYC Verifications</h1>
        <p className="mt-1 text-sm text-muted-foreground tabular-nums">
          Review identity submissions, approve applicants, or request corrections.
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Card>
          <CardContent className="flex items-center justify-between p-4">
            <span className="text-sm text-muted-foreground">Total</span>
            <Badge variant="outline" className="tabular-nums">
              {counts.total}
            </Badge>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="flex items-center justify-between p-4">
            <span className="text-sm text-muted-foreground">Pending</span>
            <Badge variant="warning" className="tabular-nums">
              {counts.pending}
            </Badge>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="flex items-center justify-between p-4">
            <span className="text-sm text-muted-foreground">Verified</span>
            <Badge variant="success" className="tabular-nums">
              {counts.verified}
            </Badge>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="flex items-center justify-between p-4">
            <span className="text-sm text-muted-foreground">Rejected</span>
            <Badge variant="destructive" className="tabular-nums">
              {counts.rejected}
            </Badge>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <CardTitle className="text-base">Submissions</CardTitle>
            <div className="flex flex-wrap items-center gap-2">
              <Input
                placeholder="Search name, email, phone..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full sm:w-60"
              />
              <select
                aria-label="Filter KYC status"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="h-10 rounded-xl border border-border bg-card px-3 text-sm text-foreground"
              >
                <option value="all">All Statuses</option>
                <option value="pending">Pending</option>
                <option value="verified">Verified</option>
                <option value="rejected">Rejected</option>
              </select>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {records.length === 0 ? (
            <EmptyState
              icon={UserCheck}
              title="No KYC submissions found"
              description="User identity verification requests appear here for review."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border text-left text-xs uppercase text-muted-foreground">
                    <th className="px-3 py-2.5 font-medium">Applicant</th>
                    <th className="px-3 py-2.5 font-medium">Account</th>
                    <th className="px-3 py-2.5 font-medium">Phone</th>
                    <th className="px-3 py-2.5 font-medium">Purpose</th>
                    <th className="px-3 py-2.5 font-medium">Status</th>
                    <th className="px-3 py-2.5 font-medium">Submitted</th>
                    <th className="px-3 py-2.5 font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {records.map((r) => (
                    <tr key={r.id} className="hover:bg-surface-subtle/50">
                      <td className="px-3 py-3 font-medium text-foreground">
                        {r.fullName}
                      </td>
                      <td className="px-3 py-3 text-xs text-muted-foreground">
                        <div>{r.user?.email ?? r.userId}</div>
                        {r.user?.plan && (
                          <span className="font-mono text-[11px] uppercase text-foreground/70">
                            {r.user.plan}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-3 font-mono text-xs">
                        {r.phone ?? "—"}
                      </td>
                      <td className="max-w-[200px] truncate px-3 py-3 text-xs text-muted-foreground">
                        {r.purpose ?? "—"}
                      </td>
                      <td className="px-3 py-3">
                        <Badge variant={statusBadgeVariant[r.status]}>
                          {r.status}
                        </Badge>
                      </td>
                      <td className="px-3 py-3 text-xs text-muted-foreground">
                        {new Date(r.createdAt).toLocaleDateString()}
                      </td>
                      <td className="px-3 py-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => setDetailRecord(r)}
                          >
                            <Eye className="h-3.5 w-3.5" />
                            View
                          </Button>
                          {r.status !== "verified" && (
                            <Button
                              variant="outline"
                              size="sm"
                              className="border-success/40 text-success hover:bg-success-muted"
                              disabled={actingId === r.id}
                              onClick={() => void handleAction(r.id, "verify")}
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Approve
                            </Button>
                          )}
                          {r.status !== "rejected" && (
                            <Button
                              variant="destructive"
                              size="sm"
                              disabled={actingId === r.id}
                              onClick={() => {
                                setRejectModal(r);
                                setRejectionReason(r.rejectionReason ?? "");
                              }}
                            >
                              <XCircle className="h-3.5 w-3.5" />
                              Reject
                            </Button>
                          )}
                          {r.status !== "pending" && (
                            <Button
                              variant="outline"
                              size="sm"
                              disabled={actingId === r.id}
                              onClick={() => void handleAction(r.id, "reset")}
                            >
                              <RotateCcw className="h-3.5 w-3.5" />
                              Reset
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog
        open={!!detailRecord}
        onOpenChange={(open) => {
          if (!open) setDetailRecord(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>KYC Details — {detailRecord?.fullName}</DialogTitle>
          </DialogHeader>
          {detailRecord && (
            <div className="space-y-2.5 rounded-2xl border border-border bg-surface-subtle p-4 text-sm">
              <div className="flex justify-between gap-4">
                <span className="text-muted-foreground">Account</span>
                <span>{detailRecord.user?.email ?? detailRecord.userId}</span>
              </div>
              <div className="flex justify-between gap-4">
                <span className="text-muted-foreground">Date of Birth</span>
                <span>{detailRecord.dateOfBirth}</span>
              </div>
              <div className="flex justify-between gap-4">
                <span className="text-muted-foreground">Phone</span>
                <span className="font-mono">{detailRecord.phone ?? "—"}</span>
              </div>
              <div className="flex justify-between gap-4">
                <span className="text-muted-foreground">Address</span>
                <span className="text-right">{detailRecord.address}</span>
              </div>
              <div className="flex justify-between gap-4">
                <span className="text-muted-foreground">Purpose</span>
                <span className="text-right">{detailRecord.purpose ?? "—"}</span>
              </div>
              {detailRecord.idType && (
                <div className="flex justify-between gap-4">
                  <span className="text-muted-foreground">ID Document</span>
                  <span className="font-mono">
                    {detailRecord.idType}: {detailRecord.idNumber ?? "—"}
                  </span>
                </div>
              )}
              {detailRecord.rejectionReason && (
                <div className="flex justify-between gap-4">
                  <span className="text-muted-foreground">Rejection Reason</span>
                  <span className="text-right text-danger">
                    {detailRecord.rejectionReason}
                  </span>
                </div>
              )}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setDetailRecord(null)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={!!rejectModal}
        onOpenChange={(open) => {
          if (!open) setRejectModal(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reject KYC — {rejectModal?.fullName}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <Label htmlFor="kyc-reject-reason">Reason for rejection</Label>
            <Input
              id="kyc-reject-reason"
              placeholder="e.g., Incomplete address or invalid phone"
              value={rejectionReason}
              onChange={(e) => setRejectionReason(e.target.value)}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRejectModal(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={!rejectModal || actingId === rejectModal.id}
              onClick={() =>
                rejectModal &&
                void handleAction(rejectModal.id, "reject", rejectionReason)
              }
            >
              Confirm Reject
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
