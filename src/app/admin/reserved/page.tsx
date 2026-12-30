"use client";

import { useEffect, useState } from "react";
import { useSession } from "next-auth/react";
import { redirect } from "next/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { EmptyState, LoadingState } from "@/components/ui/state";
import { Trash2, Plus, ShieldBan } from "lucide-react";

const HARDCODED_RESERVED = [
  "admin", "mail", "ftp", "root", "localhost", "www", "support", "abuse",
  "api", "cloudflare", "vercel", "ns1", "ns2", "ns3", "ns4", "smtp", "imap",
  "pop3", "blog", "help", "status", "docs", "dev", "staging", "test", "demo",
  "app", "dashboard", "console", "cdn", "assets", "static", "media", "img",
  "css", "js", "fonts",
];

type DbEntry = { id: string; name: string };

export default function AdminReservedPage() {
  const { status } = useSession();
  const [dbEntries, setDbEntries] = useState<DbEntry[]>([]);
  const [newName, setNewName] = useState("");
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (status === "unauthenticated") redirect("/auth/login");
    if (status !== "authenticated") return;
    let active = true;

    fetch("/api/admin/reserved")
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error("Failed"))))
      .then((data) => {
        if (active) setDbEntries(data);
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

  const addName = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    setSaving(true);
    try {
      const res = await fetch("/api/admin/reserved", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: newName.trim() }),
      });
      if (!res.ok) throw new Error("Failed to create");
      const created: DbEntry = await res.json();
      setDbEntries((prev) => [...prev, created].sort((a, b) => a.name.localeCompare(b.name)));
      setNewName("");
    } finally {
      setSaving(false);
    }
  };

  const deleteName = async (id: string) => {
    if (!confirm("Remove this reserved name?")) return;
    setDeleting(id);
    try {
      const res = await fetch(`/api/admin/reserved/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Failed to delete");
      setDbEntries((prev) => prev.filter((e) => e.id !== id));
    } finally {
      setDeleting(null);
    }
  };

  const dbNames = new Set(dbEntries.map((r) => r.name.toLowerCase()));
  const hardcodedNames = HARDCODED_RESERVED.filter((n) => !dbNames.has(n));

  const mergedReserved = [
    ...hardcodedNames.map((n) => ({ name: n, reason: "Hardcoded" as const })),
    ...dbEntries.map((r) => ({ name: r.name, reason: "Database" as const, id: r.id })),
  ].sort((a, b) => a.name.localeCompare(b.name));

  if (status === "loading" || loading) {
    return <LoadingState label="Loading reserved names..." rows={3} />;
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-medium tracking-tight">Reserved Names</h1>
        <p className="mt-1 text-sm text-muted-foreground tabular-nums">
          {mergedReserved.length} names blocked from registration
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Add Reserved Name</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={addName} className="flex flex-wrap gap-2">
            <Input
              placeholder="Enter a name to reserve..."
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              className="max-w-xs"
            />
            <Button type="submit" variant="primary" size="sm" disabled={saving}>
              <Plus size={14} />
              {saving ? "Adding..." : "Add"}
            </Button>
          </form>
        </CardContent>
      </Card>

      {mergedReserved.length === 0 ? (
        <EmptyState
          icon={ShieldBan}
          title="No reserved names configured"
          description="Add reserved subdomain labels above."
        />
      ) : (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Reserved Subdomain Names</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex flex-wrap gap-2">
              {mergedReserved.map((r) => {
                const dbEntry = dbEntries.find((e) => e.name === r.name);
                return (
                  <Badge key={r.name} variant="outline" className="group relative pr-2 font-mono text-xs">
                    {r.name}
                    {dbEntry && (
                      <button
                        type="button"
                        onClick={() => deleteName(dbEntry.id)}
                        disabled={deleting === dbEntry.id}
                        className="ml-1.5 inline-flex h-4 w-4 cursor-pointer items-center justify-center rounded-full text-foreground/70 transition-colors hover:bg-danger-muted hover:text-danger"
                        title="Remove"
                        aria-label={`Remove ${r.name}`}
                      >
                        <Trash2 size={10} />
                      </button>
                    )}
                  </Badge>
                );
              })}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
