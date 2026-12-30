import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { authOptions } from "@/lib/auth";
import { supabase } from "@/lib/supabase";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export default async function AdminOverviewPage() {
  const session = await getServerSession(authOptions);
  const userId = (session?.user as { id?: string })?.id;
  if (!userId) redirect("/auth/login");

  const { data: user } = await supabase
    .from("users")
    .select("role")
    .eq("id", userId)
    .single();

  if (user?.role !== "ADMIN" && user?.role !== "SUPER_ADMIN") redirect("/dashboard");

  const cloudflareConfigured =
    !!process.env.CLOUDFLARE_API_EMAIL &&
    !!process.env.CLOUDFLARE_API_KEY &&
    !!process.env.CLOUDFLARE_ZONE_ID;

  const [
    { count: totalUsers },
    { count: totalSubdomains },
    { count: totalRecords },
    { count: totalDomains },
    { count: reservedCount },
    { count: totalApiKeys },
    { count: activeSubdomains },
    { count: suspendedSubdomains },
    { count: pendingSubdomains },
    { count: bannedUsers },
    { count: totalKyc },
    { count: approvedKyc },
    { data: recentUsers },
    { data: recentSubdomains },
    { data: recentActivity },
  ] = await Promise.all([
    supabase.from("users").select("*", { count: "exact", head: true }),
    supabase.from("subdomains").select("*", { count: "exact", head: true }),
    supabase.from("dns_records").select("*", { count: "exact", head: true }),
    supabase.from("root_domains").select("*", { count: "exact", head: true }),
    supabase.from("reserved_names").select("*", { count: "exact", head: true }),
    supabase.from("api_keys").select("*", { count: "exact", head: true }),
    supabase.from("subdomains").select("*", { count: "exact", head: true }).eq("status", "ACTIVE"),
    supabase.from("subdomains").select("*", { count: "exact", head: true }).eq("status", "SUSPENDED"),
    supabase.from("subdomains").select("*", { count: "exact", head: true }).eq("status", "PENDING"),
    supabase.from("users").select("*", { count: "exact", head: true }).eq("is_banned", true),
    supabase.from("kyc_verifications").select("*", { count: "exact", head: true }),
    supabase.from("kyc_verifications").select("*", { count: "exact", head: true }).eq("status", "APPROVED"),
    supabase
      .from("users")
      .select("id, name, email, role, created_at")
      .order("created_at", { ascending: false })
      .limit(5),
    supabase
      .from("subdomains")
      .select("*, user:users(name, email)")
      .order("created_at", { ascending: false })
      .limit(5),
    supabase
      .from("activities")
      .select("*, user:users(name, email)")
      .order("created_at", { ascending: false })
      .limit(10),
  ]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-medium tracking-tight">Admin Overview</h1>
          <p className="mt-1 text-sm text-muted-foreground">Platform-wide statistics and management</p>
        </div>
        <div className="flex shrink-0 items-center gap-2 rounded-full bg-surface-subtle px-3 py-1.5">
          <span
            className={`h-2 w-2 rounded-full ${
              cloudflareConfigured ? "bg-success" : "bg-danger"
            }`}
          />
          <span className="text-xs text-muted-foreground">
            Cloudflare {cloudflareConfigured ? "Connected" : "Not Configured"}
          </span>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <Card>
          <CardHeader className="p-4 pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">Total Users</CardTitle>
          </CardHeader>
          <CardContent className="p-4 pt-0">
            <p className="text-2xl font-medium tracking-tight tabular-nums">{totalUsers}</p>
            <p className="mt-1 text-xs text-muted-foreground tabular-nums">{bannedUsers} banned</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="p-4 pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">Subdomains</CardTitle>
          </CardHeader>
          <CardContent className="p-4 pt-0">
            <p className="text-2xl font-medium tracking-tight tabular-nums">{totalSubdomains}</p>
            <div className="mt-1 flex flex-wrap gap-1.5 text-xs text-muted-foreground tabular-nums">
              <span className="text-success">{activeSubdomains} active</span>
              {(suspendedSubdomains ?? 0) > 0 && (
                <span className="text-danger">{suspendedSubdomains ?? 0} suspended</span>
              )}
              {(pendingSubdomains ?? 0) > 0 && (
                <span className="text-warning">{pendingSubdomains ?? 0} pending</span>
              )}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="p-4 pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">DNS Records</CardTitle>
          </CardHeader>
          <CardContent className="p-4 pt-0">
            <p className="text-2xl font-medium tracking-tight tabular-nums">{totalRecords}</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="p-4 pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">Root Domains</CardTitle>
          </CardHeader>
          <CardContent className="p-4 pt-0">
            <p className="text-2xl font-medium tracking-tight tabular-nums">{totalDomains}</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="p-4 pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">API Keys</CardTitle>
          </CardHeader>
          <CardContent className="p-4 pt-0">
            <p className="text-2xl font-medium tracking-tight tabular-nums">{totalApiKeys ?? 0}</p>
            <p className="mt-1 text-xs text-muted-foreground tabular-nums">{reservedCount ?? 0} reserved names</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="p-4 pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">KYC Verifications</CardTitle>
          </CardHeader>
          <CardContent className="p-4 pt-0">
            <p className="text-2xl font-medium tracking-tight tabular-nums">{totalKyc}</p>
            <p className="mt-1 text-xs text-success tabular-nums">{approvedKyc} approved</p>
          </CardContent>
        </Card>
      </div>

      <div className="grid min-w-0 gap-4 lg:grid-cols-3 lg:gap-6">
        <Card className="overflow-hidden lg:col-span-2">
          <CardHeader className="p-5">
            <CardTitle className="text-base">Recent Activity</CardTitle>
          </CardHeader>
          <CardContent className="p-5 pt-0">
            {(recentActivity?.length ?? 0) === 0 ? (
              <p className="text-sm text-muted-foreground">No recent activity</p>
            ) : (
              <div className="divide-y divide-border">
                {recentActivity?.map(
                  (a: {
                    id: string;
                    description: string;
                    created_at: string;
                    user?: { name: string | null; email: string | null } | null;
                  }) => (
                    <div
                      key={a.id}
                      className="flex flex-col gap-0.5 py-2.5 first:pt-0 last:pb-0 sm:flex-row sm:items-start sm:justify-between sm:gap-2"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm">{a.description}</p>
                        <p className="truncate text-xs text-muted-foreground">
                          {a.user?.name || a.user?.email || "System"}
                        </p>
                      </div>
                      <span className="text-xs text-subtle-foreground sm:shrink-0 sm:whitespace-nowrap">
                        {new Date(a.created_at).toLocaleDateString()}
                      </span>
                    </div>
                  ),
                )}
              </div>
            )}
          </CardContent>
        </Card>

        <div className="min-w-0 space-y-4 lg:space-y-6">
          <Card className="overflow-hidden">
            <CardHeader className="p-5">
              <div className="flex items-center justify-between">
                <CardTitle className="text-base">Recent Users</CardTitle>
                <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{totalUsers ?? 0} total</span>
              </div>
            </CardHeader>
            <CardContent className="p-5 pt-0">
              {(recentUsers?.length ?? 0) === 0 ? (
                <p className="text-sm text-muted-foreground">No users yet</p>
              ) : (
                <div className="divide-y divide-border">
                  {recentUsers?.map(
                    (u: { id: string; name: string | null; email: string; role: string; created_at: string }) => (
                      <div
                        key={u.id}
                        className="flex flex-col gap-0.5 py-2.5 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium">{u.name || "Unnamed"}</p>
                          <p className="truncate text-xs text-muted-foreground">{u.email}</p>
                        </div>
                        <span className="text-xs text-subtle-foreground sm:shrink-0">
                          {new Date(u.created_at).toLocaleDateString()}
                        </span>
                      </div>
                    ),
                  )}
                </div>
              )}
            </CardContent>
          </Card>

          <Card className="overflow-hidden">
            <CardHeader className="p-5">
              <div className="flex items-center justify-between">
                <CardTitle className="text-base">Recent Subdomains</CardTitle>
                <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{totalSubdomains ?? 0} total</span>
              </div>
            </CardHeader>
            <CardContent className="p-5 pt-0">
              {(recentSubdomains?.length ?? 0) === 0 ? (
                <p className="text-sm text-muted-foreground">No subdomains yet</p>
              ) : (
                <div className="divide-y divide-border">
                  {recentSubdomains?.map(
                    (s: {
                      id: string;
                      name: string;
                      domain: string;
                      created_at: string;
                      user?: { name: string | null; email: string | null } | null;
                    }) => (
                      <div
                        key={s.id}
                        className="flex flex-col gap-0.5 py-2.5 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-mono text-sm">
                            {s.name}.{s.domain}
                          </p>
                          <p className="truncate text-xs text-muted-foreground">
                            {s.user?.name || s.user?.email}
                          </p>
                        </div>
                        <span className="text-xs text-subtle-foreground sm:shrink-0">
                          {new Date(s.created_at).toLocaleDateString()}
                        </span>
                      </div>
                    ),
                  )}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
