"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { LoadingState, EmptyState } from "@/components/ui/state";
import { Key, ExternalLink } from "lucide-react";
import { formatRelativeTime } from "@/lib/utils";

interface ApiKeySummary {
  id: string;
  name: string;
  created_at: string;
  last_used_at: string | null;
}

export default function DeveloperApiKeys() {
  const [apiKeys, setApiKeys] = useState<ApiKeySummary[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchApiKeys = async () => {
      const res = await fetch("/api/api-keys");
      if (res.ok) {
        const data = await res.json();
        setApiKeys(Array.isArray(data) ? data : (data.keys ?? []));
      }
    };
    fetchApiKeys().finally(() => setLoading(false));
  }, []);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-medium tracking-tight">API Keys</h1>
          <p className="mt-1 text-sm text-muted-foreground">Summary of your API keys.</p>
        </div>
        <Link href="/dashboard/api-keys" className={buttonVariants({ variant: "primary", size: "sm" })}>
          <ExternalLink className="h-4 w-4" /> Full Management
        </Link>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>All Keys</CardTitle>
          <CardDescription>Full management is available on the dedicated page.</CardDescription>
        </CardHeader>
        <CardContent>
          {loading ? (
            <LoadingState label="Loading API keys..." rows={3} />
          ) : apiKeys.length === 0 ? (
            <EmptyState
              icon={Key}
              title="No API keys yet"
              description="Create an API key to authenticate SDK and REST API requests."
              action={
                <Link href="/dashboard/api-keys" className={buttonVariants({ variant: "primary", size: "sm" })}>
                  Create Your First Key
                </Link>
              }
            />
          ) : (
            <div className="space-y-2.5">
              {apiKeys.map((key) => (
                <div
                  key={key.id}
                  className="flex items-center justify-between gap-4 rounded-xl border border-border bg-surface-subtle/40 px-4 py-3"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{key.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {key.last_used_at ? `Last used ${formatRelativeTime(key.last_used_at)}` : "Never used"}
                    </p>
                  </div>
                  <Badge variant="success">Active</Badge>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
