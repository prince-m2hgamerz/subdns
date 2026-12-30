"use client";

import { useState, useEffect } from "react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { LoadingState, EmptyState } from "@/components/ui/state";
import { Activity } from "lucide-react";
import { formatDate } from "@/lib/utils";

interface ActivityItem {
  id: string;
  action: string;
  details: string | null;
  ipAddress: string | null;
  createdAt: string;
}

export default function DeveloperActivity() {
  const [activities, setActivities] = useState<ActivityItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchActivity = async () => {
      const res = await fetch("/api/activity?limit=50");
      if (res.ok) {
        const data = await res.json();
        setActivities(data.activities ?? []);
      }
    };
    fetchActivity().finally(() => setLoading(false));
  }, []);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-medium tracking-tight">Activity Logs</h1>
        <p className="mt-1 text-sm text-muted-foreground">Recent API requests and account activity.</p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Activity Logs</CardTitle>
          <CardDescription>Recent API requests and account activity</CardDescription>
        </CardHeader>
        <CardContent>
          {loading ? (
            <LoadingState label="Loading activity..." rows={4} />
          ) : activities.length === 0 ? (
            <EmptyState
              icon={Activity}
              title="No activity recorded yet"
              description="API and account events will appear here."
            />
          ) : (
            <div className="space-y-2.5">
              {activities.map((a) => (
                <div
                  key={a.id}
                  className="flex items-start justify-between gap-4 rounded-xl border border-border bg-surface-subtle/40 px-4 py-3"
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium">{a.action}</p>
                    {a.details && <p className="truncate text-xs text-muted-foreground">{a.details}</p>}
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="text-xs text-muted-foreground">{formatDate(a.createdAt)}</p>
                    {a.ipAddress && <p className="font-mono text-[11px] text-muted-foreground">{a.ipAddress}</p>}
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
