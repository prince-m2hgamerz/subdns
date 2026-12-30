"use client";

import { useState, useEffect } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState, LoadingState } from "@/components/ui/state";
import { Activity } from "lucide-react";

interface ActivityItem {
  id: string;
  event: string;
  metadata: string | null;
  ip: string | null;
  userAgent: string | null;
  createdAt: string;
}

export default function ActivityPage() {
  const [activities, setActivities] = useState<ActivityItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    fetch("/api/activity")
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error("Failed to load"))))
      .then((data) => {
        if (active) setActivities(data.activities ?? []);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-medium tracking-tight text-foreground">Activity</h1>
        <p className="mt-1 text-sm text-muted-foreground">Your recent events and changes</p>
      </div>

      {loading ? (
        <LoadingState label="Loading activity..." rows={4} />
      ) : (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Event Log</CardTitle>
          </CardHeader>
          <CardContent>
            {activities.length === 0 ? (
              <EmptyState
                icon={Activity}
                title="No activity yet"
                description="Events will appear here as you create subdomains and modify DNS records."
              />
            ) : (
              <div className="divide-y divide-border rounded-xl border border-border">
                {activities.map((event) => (
                  <div
                    key={event.id}
                    className="flex flex-wrap items-center justify-between gap-2 px-4 py-3"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-foreground">{event.event}</p>
                      <p className="mt-0.5 break-words font-mono text-xs text-muted-foreground">
                        {event.ip ? `IP: ${event.ip}` : ""}
                        {event.metadata ? ` | ${JSON.stringify(event.metadata).slice(0, 80)}` : ""}
                      </p>
                    </div>
                    <span className="text-xs tabular-nums text-subtle-foreground">
                      {new Date(event.createdAt).toLocaleString()}
                    </span>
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
