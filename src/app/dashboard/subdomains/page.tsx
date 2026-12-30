import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { authOptions } from "@/lib/auth";
import { supabase } from "@/lib/supabase";
import Link from "next/link";
import { Globe, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/state";

type Subdomain = {
  id: string;
  name: string;
  domain: string;
  target: string;
  dns_mode: string;
  nameservers: string[] | null;
  proxied: boolean;
  status: string;
  created_at: string;
  dns_records: { id: string }[];
};

export default async function SubdomainsPage() {
  const session = await getServerSession(authOptions);
  const userId = (session?.user as { id?: string })?.id;
  if (!userId) redirect("/auth/login");

  const { data: subdomains } = await supabase
    .from("subdomains")
    .select("*, dns_records(id)")
    .eq("user_id", userId)
    .order("created_at", { ascending: false });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-medium tracking-tight text-foreground">Subdomains</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Manage your subdomains and DNS records
          </p>
        </div>
        <Link href="/dashboard/subdomains/new">
          <Button variant="primary" size="sm">
            <Plus className="h-4 w-4" /> New Subdomain
          </Button>
        </Link>
      </div>

      {(subdomains?.length ?? 0) === 0 ? (
        <EmptyState
          icon={Globe}
          title="No subdomains yet"
          description="Claim your first subdomain on m2hio.in to configure DNS records and automatic SSL."
          action={
            <Link href="/dashboard/subdomains/new">
              <Button variant="primary" size="sm">
                <Plus className="h-4 w-4" /> Create Subdomain
              </Button>
            </Link>
          }
        />
      ) : (
        <div className="space-y-2.5">
          {subdomains?.map((sub: Subdomain) => (
            <Link key={sub.id} href={`/dashboard/subdomains/${sub.id}`} className="block">
              <Card hover>
                <CardContent className="flex items-center justify-between gap-3 py-4">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-foreground">
                      {sub.name}.{sub.domain}
                    </p>
                    <p className="mt-0.5 truncate font-mono text-xs text-muted-foreground">
                      {sub.dns_mode === "DELEGATED"
                        ? `${sub.nameservers?.length ?? 0} nameservers`
                        : `${sub.target} · ${sub.dns_records?.length ?? 0} records`}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    {sub.dns_mode === "DELEGATED" ? (
                      <Badge variant="info">Delegated</Badge>
                    ) : (
                      sub.proxied && <Badge variant="outline">Proxied</Badge>
                    )}
                    <Badge variant={sub.status === "ACTIVE" ? "success" : "outline"}>
                      {sub.status}
                    </Badge>
                  </div>
                </CardContent>
              </Card>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
