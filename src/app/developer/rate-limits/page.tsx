"use client";

import { useState, useEffect } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { LoadingState } from "@/components/ui/state";
import { Gauge } from "lucide-react";

interface Tier {
  name: string;
  rpm: number;
  burst: number;
  current: number;
  barClass: string;
}

const defaultTiers: Tier[] = [
  { name: "Free", rpm: 30, burst: 10, current: 4, barClass: "bg-muted-foreground" },
  { name: "Pro", rpm: 300, burst: 50, current: 42, barClass: "bg-info" },
  { name: "Business", rpm: 3000, burst: 200, current: 0, barClass: "bg-accent" },
  { name: "Enterprise", rpm: 30000, burst: 1000, current: 0, barClass: "bg-warning" },
];

export default function RateLimitsPage() {
  const [tiers] = useState<Tier[]>(defaultTiers);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const timer = setTimeout(() => setLoading(false), 600);
    return () => clearTimeout(timer);
  }, []);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-medium tracking-tight">Rate Limits</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          API rate limit tiers and current usage for your account.
        </p>
      </div>

      {loading ? (
        <LoadingState label="Loading rate limit tiers..." rows={4} />
      ) : (
        <div className="space-y-3">
          {tiers.map((tier) => (
            <Card key={tier.name}>
              <CardHeader className="pb-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <CardTitle className="text-base">{tier.name}</CardTitle>
                    <Badge variant="outline" className="font-mono text-xs">
                      {tier.rpm.toLocaleString()} req/min
                    </Badge>
                  </div>
                  <Badge variant="outline" className="text-xs tabular-nums">
                    Burst: {tier.burst}
                  </Badge>
                </div>
              </CardHeader>
              <CardContent>
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs text-muted-foreground tabular-nums">
                    <span>Current usage</span>
                    <span>
                      {tier.current} / {tier.rpm} RPM
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-surface-subtle">
                    <div
                      className={`h-2 rounded-full transition-all ${tier.barClass}`}
                      style={{ width: `${Math.min((tier.current / tier.rpm) * 100, 100)}%` }}
                    />
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Gauge className="h-4 w-4 text-muted-foreground" /> Best Practices
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm text-muted-foreground">
          <p>
            • Include <code className="rounded bg-surface-subtle px-1.5 py-0.5 font-mono text-xs">Retry-After</code>{" "}
            header handling in your client.
          </p>
          <p>
            • Use exponential backoff when you receive a{" "}
            <code className="rounded bg-surface-subtle px-1.5 py-0.5 font-mono text-xs">429</code> response.
          </p>
          <p>• Batch multiple DNS operations into a single API call where possible.</p>
          <p>• Cache responses client-side with a reasonable TTL to reduce redundant requests.</p>
          <p className="mt-2 text-xs italic">Exceed your plan limit? Upgrade to unlock a higher tier.</p>
        </CardContent>
      </Card>
    </div>
  );
}
