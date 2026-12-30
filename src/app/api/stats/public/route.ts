import { NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";

export const dynamic = "force-dynamic";

interface SiteStatsRow {
  website_visits: number | string | null;
  updated_at?: string | null;
}

async function computeAndPersistStats(incrementVisit: boolean) {
  const [
    { count: totalUsers },
    { count: totalSubdomains },
    { count: totalRecords },
    visitResult,
  ] = await Promise.all([
    supabase.from("users").select("*", { count: "exact", head: true }),
    supabase.from("subdomains").select("*", { count: "exact", head: true }),
    supabase.from("dns_records").select("*", { count: "exact", head: true }),
    incrementVisit
      ? supabase.rpc("increment_website_visits")
      : supabase
          .from("site_stats")
          .select("website_visits, updated_at")
          .eq("id", "global")
          .maybeSingle(),
  ]);

  const subdomains = totalSubdomains ?? 0;
  const dnsRecords = totalRecords ?? 0;
  const users = totalUsers ?? 0;

  let websiteVisits = 0;
  if (incrementVisit) {
    const rpcVal = (visitResult as { data: number | string | null }).data;
    websiteVisits = Number(rpcVal ?? 0);
  } else {
    const row = (visitResult as { data: SiteStatsRow | null }).data;
    websiteVisits = Number(row?.website_visits ?? 0);
  }

  const updatedAt = new Date().toISOString();

  // Persist current live snapshot into site_stats
  if (incrementVisit) {
    await supabase
      .from("site_stats")
      .update({
        subdomains_created: subdomains,
        dns_records_managed: dnsRecords,
        active_users: users,
        updated_at: updatedAt,
      })
      .eq("id", "global");
  } else {
    await supabase.from("site_stats").upsert(
      {
        id: "global",
        subdomains_created: subdomains,
        dns_records_managed: dnsRecords,
        active_users: users,
        website_visits: websiteVisits,
        updated_at: updatedAt,
      },
      { onConflict: "id" },
    );
  }

  return {
    subdomains,
    dnsRecords,
    users,
    websiteVisits,
    uptime: 99.9,
    updatedAt,
  };
}

export async function GET() {
  try {
    const stats = await computeAndPersistStats(false);
    return NextResponse.json(stats, {
      headers: { "Cache-Control": "no-store, max-age=0" },
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to fetch live stats";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST() {
  try {
    const stats = await computeAndPersistStats(true);
    return NextResponse.json(stats, {
      headers: { "Cache-Control": "no-store, max-age=0" },
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to record visit";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
