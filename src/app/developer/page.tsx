"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { LoadingState } from "@/components/ui/state";
import { Key, Webhook, ChevronRight } from "lucide-react";
import { formatRelativeTime } from "@/lib/utils";

interface ApiKeySummary {
  id: string;
  name: string;
  created_at: string;
  last_used_at: string | null;
}

interface WebhookItem {
  id: string;
  url: string;
  events: string[];
  is_active: boolean;
  last_sent_at: string | null;
  last_status: number | null;
  created_at: string;
}

interface ActivityItem {
  id: string;
  action: string;
  details: string | null;
  ipAddress: string | null;
  createdAt: string;
}

export default function DeveloperOverview() {
  const [apiKeys, setApiKeys] = useState<ApiKeySummary[]>([]);
  const [webhooks, setWebhooks] = useState<WebhookItem[]>([]);
  const [activities, setActivities] = useState<ActivityItem[]>([]);
  const [loadingKeys, setLoadingKeys] = useState(true);
  const [loadingWebhooks, setLoadingWebhooks] = useState(true);

  useEffect(() => {
    const fetchApiKeys = async () => {
      const res = await fetch("/api/api-keys");
      if (res.ok) {
        const data = await res.json();
        setApiKeys(Array.isArray(data) ? data : (data.keys ?? []));
      }
    };

    const fetchWebhooks = async () => {
      const res = await fetch("/api/webhooks");
      if (res.ok) {
        const data = await res.json();
        setWebhooks(data.webhooks ?? (Array.isArray(data) ? data : []));
      }
    };

    const fetchActivity = async () => {
      const res = await fetch("/api/activity?limit=5");
      if (res.ok) {
        const data = await res.json();
        setActivities(data.activities ?? []);
      }
    };

    fetchApiKeys().finally(() => setLoadingKeys(false));
    fetchWebhooks().finally(() => setLoadingWebhooks(false));
    fetchActivity().catch(() => {});
  }, []);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-medium tracking-tight">Overview</h1>
        <p className="mt-1 text-sm text-muted-foreground">Integrate SubDNS into your tools and workflows.</p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Quick Start</CardTitle>
          <CardDescription>Get up and running in minutes</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {[
            {
              step: 1,
              title: "Create an API Key",
              desc: "Generate a key from the API Keys section and scope it to the resources you need.",
            },
            {
              step: 2,
              title: "Read the API Docs",
              desc: "Explore the available endpoints, authentication, and error codes.",
            },
            {
              step: 3,
              title: "Set Up Webhooks",
              desc: "Subscribe to events so your services get notified in real time.",
            },
            {
              step: 4,
              title: "Install the CLI",
              desc: "Automate subdomain and DNS management from your terminal.",
            },
          ].map((item) => (
            <div key={item.step} className="flex items-start gap-3">
              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-surface-subtle text-xs font-medium text-foreground">
                {item.step}
              </div>
              <div>
                <p className="text-sm font-medium">{item.title}</p>
                <p className="text-xs text-muted-foreground">{item.desc}</p>
              </div>
            </div>
          ))}
        </CardContent>
      </Card>

      <div className="grid gap-6 md:grid-cols-2">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <div>
              <CardTitle className="text-base">API Keys</CardTitle>
              <CardDescription>{loadingKeys ? "..." : `${apiKeys.length} key${apiKeys.length !== 1 ? "s" : ""}`}</CardDescription>
            </div>
            <Key className="h-5 w-5 text-muted-foreground" />
          </CardHeader>
          <CardContent className="space-y-4">
            {loadingKeys ? (
              <LoadingState rows={2} />
            ) : apiKeys.length === 0 ? (
              <p className="text-sm text-muted-foreground">No API keys yet. Create one to get started.</p>
            ) : (
              <ul className="space-y-2">
                {apiKeys.slice(0, 3).map((key) => (
                  <li key={key.id} className="flex items-center justify-between gap-2 text-sm">
                    <span className="truncate font-medium">{key.name}</span>
                    <span className="shrink-0 text-xs text-muted-foreground">
                      {key.last_used_at ? `Used ${formatRelativeTime(key.last_used_at)}` : "Never used"}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <Link href="/developer/api-keys" className={buttonVariants({ variant: "secondary", size: "sm" })}>
              Manage Keys <ChevronRight className="h-3.5 w-3.5" />
            </Link>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <div>
              <CardTitle className="text-base">Webhooks</CardTitle>
              <CardDescription>
                {loadingWebhooks ? "..." : `${webhooks.length} endpoint${webhooks.length !== 1 ? "s" : ""}`}
              </CardDescription>
            </div>
            <Webhook className="h-5 w-5 text-muted-foreground" />
          </CardHeader>
          <CardContent className="space-y-4">
            {loadingWebhooks ? (
              <LoadingState rows={2} />
            ) : webhooks.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No webhooks configured. Subscribe to events to receive real-time notifications.
              </p>
            ) : (
              <ul className="space-y-2">
                {webhooks.slice(0, 3).map((wh) => (
                  <li key={wh.id} className="flex items-center justify-between gap-2 text-sm">
                    <span className="max-w-[200px] truncate font-mono text-xs">{wh.url}</span>
                    <Badge variant={wh.is_active ? "success" : "outline"}>
                      {wh.is_active ? "Active" : "Inactive"}
                    </Badge>
                  </li>
                ))}
              </ul>
            )}
            <Link href="/developer/webhooks" className={buttonVariants({ variant: "secondary", size: "sm" })}>
              Manage Webhooks <ChevronRight className="h-3.5 w-3.5" />
            </Link>
          </CardContent>
        </Card>
      </div>

      {activities.length > 0 && (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <CardTitle className="text-base">Recent Activity</CardTitle>
            <Link
              href="/developer/activity"
              className="text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground"
            >
              View All
            </Link>
          </CardHeader>
          <CardContent>
            <div className="space-y-2">
              {activities.slice(0, 5).map((a) => (
                <div key={a.id} className="flex items-center justify-between gap-4 text-sm">
                  <span className="truncate text-muted-foreground">{a.action}</span>
                  <span className="shrink-0 text-xs text-muted-foreground">{formatRelativeTime(a.createdAt)}</span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
