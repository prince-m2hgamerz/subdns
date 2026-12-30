"use client";

import { useEffect, useState, useMemo, Fragment } from "react";
import { useSession } from "next-auth/react";
import { redirect } from "next/navigation";
import Link from "next/link";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { LoadingState } from "@/components/ui/state";
import { PLANS } from "@/lib/plans";
import { Search, ChevronDown, ChevronUp, CheckSquare, Square } from "lucide-react";

type PlanId = "BRONZE" | "SILVER" | "GOLD";

type User = {
  id: string;
  name: string | null;
  email: string;
  role: "USER" | "ADMIN" | "SUPER_ADMIN";
  plan: PlanId;
  isBanned: boolean;
  createdAt: string;
  _count: { subdomains: number };
};

const roleCycle: Record<string, "USER" | "ADMIN"> = {
  USER: "ADMIN",
  ADMIN: "USER",
};

export default function AdminUsersPage() {
  const { status } = useSession();
  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState<string>("ALL");
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [expanded, setExpanded] = useState<string | null>(null);

  useEffect(() => {
    if (status === "unauthenticated") redirect("/auth/login");
    if (status !== "authenticated") return;
    let active = true;

    fetch("/api/admin/users")
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error("Failed"))))
      .then((data) => {
        if (active) setUsers(data);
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

  const refreshUsers = async () => {
    const res = await fetch("/api/admin/users");
    if (res.ok) setUsers(await res.json());
  };

  const filtered = useMemo(() => {
    return users.filter((u) => {
      const q = search.toLowerCase();
      if (q && !u.email.toLowerCase().includes(q) && !(u.name || "").toLowerCase().includes(q)) return false;
      if (roleFilter !== "ALL" && u.role !== roleFilter) return false;
      if (statusFilter === "BANNED" && !u.isBanned) return false;
      if (statusFilter === "ACTIVE" && u.isBanned) return false;
      return true;
    });
  }, [users, search, roleFilter, statusFilter]);

  const selectAll = selected.size === filtered.length && filtered.length > 0;
  const toggleSelect = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };
  const toggleSelectAll = () => {
    if (selectAll) {
      setSelected(new Set());
    } else {
      setSelected(new Set(filtered.map((u) => u.id)));
    }
  };

  const updateUser = async (id: string, body: Record<string, unknown>) => {
    setActionLoading(id);
    try {
      const res = await fetch(`/api/admin/users/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) throw new Error("Failed to update");
      const data: User = await res.json();
      setUsers((prev) => prev.map((u) => (u.id === id ? data : u)));
    } finally {
      setActionLoading(null);
    }
  };

  const changePlan = async (id: string, plan: PlanId) => {
    await updateUser(id, { plan });
  };

  const batchUpdate = async (body: Record<string, unknown>) => {
    const ids = Array.from(selected);
    setActionLoading("batch");
    try {
      await Promise.all(
        ids.map((id) =>
          fetch(`/api/admin/users/${id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
          }),
        ),
      );
      await refreshUsers();
      setSelected(new Set());
    } finally {
      setActionLoading(null);
    }
  };

  if (status === "loading" || loading) {
    return <LoadingState label="Loading users..." rows={5} />;
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-medium tracking-tight">Users</h1>
        <p className="mt-1 text-sm text-muted-foreground tabular-nums">{users.length} total users</p>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Search by name or email..."
            className="max-w-xs pl-9"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <select
          aria-label="Filter by role"
          className="h-10 rounded-xl border border-border bg-card px-3 text-sm text-foreground"
          value={roleFilter}
          onChange={(e) => setRoleFilter(e.target.value)}
        >
          <option value="ALL">All Roles</option>
          <option value="USER">User</option>
          <option value="ADMIN">Admin</option>
          <option value="SUPER_ADMIN">Super Admin</option>
        </select>
        <select
          aria-label="Filter by status"
          className="h-10 rounded-xl border border-border bg-card px-3 text-sm text-foreground"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
        >
          <option value="ALL">All Status</option>
          <option value="ACTIVE">Active</option>
          <option value="BANNED">Banned</option>
        </select>
        {selected.size > 0 && (
          <div className="flex items-center gap-2">
            <span className="text-xs text-muted-foreground tabular-nums">{selected.size} selected</span>
            <Button
              variant="outline"
              size="sm"
              disabled={actionLoading === "batch"}
              onClick={() => batchUpdate({ banned: true })}
            >
              Ban All
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={actionLoading === "batch"}
              onClick={() => batchUpdate({ banned: false })}
            >
              Unban All
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setSelected(new Set())}>
              Clear
            </Button>
          </div>
        )}
      </div>

      <Card className="overflow-hidden">
        <CardHeader>
          <CardTitle className="text-base">All Users</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border bg-surface-subtle/50 text-left text-xs uppercase text-muted-foreground">
                  <th className="w-10 px-3 py-2.5">
                    <button
                      type="button"
                      aria-label="Select all users"
                      onClick={toggleSelectAll}
                      className="cursor-pointer text-muted-foreground hover:text-foreground"
                    >
                      {selectAll ? <CheckSquare size={16} /> : <Square size={16} />}
                    </button>
                  </th>
                  <th className="px-3 py-2.5 font-medium">Name</th>
                  <th className="px-3 py-2.5 font-medium">Email</th>
                  <th className="px-3 py-2.5 font-medium">Role</th>
                  <th className="px-3 py-2.5 font-medium">Plan</th>
                  <th className="px-3 py-2.5 font-medium">Status</th>
                  <th className="px-3 py-2.5 font-medium">Subdomains</th>
                  <th className="px-3 py-2.5 font-medium">Joined</th>
                  <th className="px-3 py-2.5 font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filtered.map((u) => (
                  <Fragment key={u.id}>
                    <tr className="hover:bg-surface-subtle/50">
                      <td className="px-3 py-3">
                        <button
                          type="button"
                          aria-label={`Select ${u.email}`}
                          onClick={() => toggleSelect(u.id)}
                          className="cursor-pointer text-muted-foreground hover:text-foreground"
                        >
                          {selected.has(u.id) ? <CheckSquare size={16} /> : <Square size={16} />}
                        </button>
                      </td>
                      <td className="px-3 py-3">
                        <div className="flex items-center gap-2">
                          <span>{u.name || "—"}</span>
                          <button
                            type="button"
                            aria-label="Toggle user details"
                            onClick={() => setExpanded(expanded === u.id ? null : u.id)}
                            className="cursor-pointer text-muted-foreground hover:text-foreground"
                          >
                            {expanded === u.id ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                          </button>
                        </div>
                      </td>
                      <td className="max-w-[200px] truncate px-3 py-3 font-mono text-xs">{u.email}</td>
                      <td className="px-3 py-3">
                        <Badge variant={u.role === "ADMIN" || u.role === "SUPER_ADMIN" ? "default" : "outline"}>
                          {u.role}
                        </Badge>
                      </td>
                      <td className="px-3 py-3">
                        <select
                          aria-label={`Plan for ${u.email}`}
                          className="h-8 rounded-lg border border-border bg-card px-2 text-xs text-foreground"
                          value={u.plan}
                          disabled={actionLoading === u.id}
                          onChange={(e) => changePlan(u.id, e.target.value as PlanId)}
                        >
                          {Object.values(PLANS).map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-3 py-3">
                        {u.isBanned ? (
                          <Badge variant="destructive">Banned</Badge>
                        ) : (
                          <Badge variant="success">Active</Badge>
                        )}
                      </td>
                      <td className="px-3 py-3 tabular-nums">{u._count.subdomains}</td>
                      <td className="px-3 py-3 text-xs text-muted-foreground">
                        {new Date(u.createdAt).toLocaleDateString()}
                      </td>
                      <td className="px-3 py-3">
                        <div className="flex items-center gap-1.5">
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={actionLoading === u.id}
                            onClick={() =>
                              updateUser(u.id, {
                                role: roleCycle[u.role] ?? "USER",
                              })
                            }
                          >
                            {u.role === "ADMIN" || u.role === "SUPER_ADMIN" ? "Demote" : "Promote"}
                          </Button>
                          <Button
                            variant={u.isBanned ? "outline" : "destructive"}
                            size="sm"
                            disabled={actionLoading === u.id}
                            onClick={() => updateUser(u.id, { banned: !u.isBanned })}
                          >
                            {u.isBanned ? "Unban" : "Ban"}
                          </Button>
                        </div>
                      </td>
                    </tr>
                    {expanded === u.id && (
                      <tr className="bg-surface-subtle/50">
                        <td colSpan={9} className="px-6 py-4">
                          <div className="grid grid-cols-1 gap-4 text-sm sm:grid-cols-2 lg:grid-cols-5">
                            <div>
                              <span className="text-xs font-medium text-muted-foreground">User ID</span>
                              <p className="font-mono text-xs">{u.id}</p>
                            </div>
                            <div>
                              <span className="text-xs font-medium text-muted-foreground">Email Verified</span>
                              <p className="text-xs">{u.createdAt ? "Yes (registered)" : "—"}</p>
                            </div>
                            <div>
                              <span className="text-xs font-medium text-muted-foreground">Plan</span>
                              <p className="text-xs">{PLANS[u.plan]?.name || u.plan}</p>
                            </div>
                            <div>
                              <span className="text-xs font-medium text-muted-foreground">Subdomains</span>
                              <p className="text-xs">
                                <Link href={`/admin/subdomains?userId=${u.id}`} className="text-accent hover:underline">
                                  View {u._count.subdomains} subdomains →
                                </Link>
                              </p>
                            </div>
                            <div>
                              <span className="text-xs font-medium text-muted-foreground">Registered</span>
                              <p className="text-xs">{new Date(u.createdAt).toLocaleString()}</p>
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
                {filtered.length === 0 && (
                  <tr>
                    <td colSpan={9} className="px-4 py-10 text-center text-sm text-muted-foreground">
                      No users match your filters
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
