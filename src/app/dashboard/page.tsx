import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { authOptions } from "@/lib/auth";
import { supabase } from "@/lib/supabase";
import Link from "next/link";
import { Globe, Activity as ActivityIcon, Shield, Zap, CreditCard, AlertTriangle } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/state";
import { type PlanId } from "@/lib/plans";
import { getLivePlan } from "@/lib/plans-server";
import { getUserBillingSummary } from "@/lib/billing-engine";

async function getStats(userId: string) {
  const [
    { count: subdomainCount },
    { count: activeCount },
    { count: recordCount },
    { data: user },
    { data: recentActivity },
  ] = await Promise.all([
    supabase.from("subdomains").select("*", { count: "exact", head: true }).eq("user_id", userId),
    supabase.from("subdomains").select("*", { count: "exact", head: true }).eq("user_id", userId).eq("status", "ACTIVE"),
    supabase.from("dns_records").select("*, subdomain:subdomains!inner(user_id)", { count: "exact", head: true }).eq("subdomain.user_id", userId),
    supabase.from("users").select("plan").eq("id", userId).single(),
    supabase
      .from("activities")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(10),
  ]);

  return {
    subdomainCount: subdomainCount ?? 0,
    activeCount: activeCount ?? 0,
    recordCount: recordCount ?? 0,
    currentPlan: (user?.plan as PlanId) ?? "BRONZE",
    recentActivity: recentActivity ?? [],
  };
}

export default async function DashboardPage() {
  const session = await getServerSession(authOptions);
  const userId = (session?.user as { id?: string })?.id;

  if (!userId) {
    redirect("/auth/login");
  }

  const [stats, billing] = await Promise.all([
    getStats(userId),
    getUserBillingSummary(userId),
  ]);
  const plan = await getLivePlan(billing.currentPlan);

  const cards = [
    { title: "Total Subdomains", value: stats.subdomainCount, icon: Globe },
    { title: "Active", value: stats.activeCount, icon: Shield },
    { title: "DNS Records", value: stats.recordCount, icon: Zap },
    { title: "Recent Events", value: stats.recentActivity.length, icon: ActivityIcon },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-medium tracking-tight text-foreground">Overview</h1>
        <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          <span>Welcome back, {session?.user?.name ?? "User"}</span>
          <Badge variant="outline">{plan.name}</Badge>
          <span className="text-xs text-subtle-foreground">
            {stats.subdomainCount}/{plan.maxSubdomains} subdomains
          </span>
        </div>
      </div>

      {billing.actionRequired && (
        <div className="flex flex-col gap-3 rounded-2xl border border-danger/35 bg-danger-muted/60 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-danger" />
            <div>
              <p className="text-sm font-medium text-foreground">{billing.actionRequired.title}</p>
              <p className="mt-0.5 text-xs text-muted-foreground">{billing.actionRequired.description}</p>
            </div>
          </div>
          <Link
            href={billing.actionRequired.payNowHref}
            className={buttonVariants({ variant: "primary", size: "sm", className: "shrink-0" })}
          >
            <CreditCard className="h-4 w-4" />
            Pay Now
          </Link>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {cards.map((card) => (
          <Card key={card.title}>
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardTitle className="text-xs font-medium text-muted-foreground">
                {card.title}
              </CardTitle>
              <card.icon className="h-4 w-4 text-muted-foreground" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-medium tabular-nums tracking-tight text-foreground">
                {card.value}
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Recent Activity</CardTitle>
        </CardHeader>
        <CardContent>
          {stats.recentActivity.length === 0 ? (
            <EmptyState
              icon={ActivityIcon}
              title="No activity yet"
              description="Create your first subdomain to see activity events here."
            />
          ) : (
            <div className="divide-y divide-border rounded-xl border border-border">
              {stats.recentActivity.map((event: { id: string; type: string; metadata: unknown; created_at: string }) => (
                <div
                  key={event.id}
                  className="flex items-center justify-between gap-3 px-4 py-3"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-foreground">{event.type}</p>
                    {event.metadata ? (
                      <p className="mt-0.5 truncate font-mono text-xs text-muted-foreground">
                        {typeof event.metadata === "string"
                          ? event.metadata
                          : JSON.stringify(event.metadata).slice(0, 100)}
                      </p>
                    ) : null}
                  </div>
                  <span className="shrink-0 text-xs tabular-nums text-subtle-foreground">
                    {new Date(event.created_at).toLocaleDateString()}
                  </span>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
