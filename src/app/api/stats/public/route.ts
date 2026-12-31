import { NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";

export const dynamic = "force-dynamic";

interface SiteStatsRow {
  website_visits: number | string | null;
  updated_at?: string | null;
}

interface PublicStatsSnapshot {
  subdomains: number;
  dnsRecords: number;
  users: number;
  websiteVisits: number;
  uptime: number;
  updatedAt: string;
}

const STATS_CACHE_TTL_MS = 30_000;
let cachedPublicStats: PublicStatsSnapshot | null = null;
let cachedPublicStatsExpiresAt = 0;
let inFlightPublicStats: Promise<PublicStatsSnapshot> | null = null;

async function computeAndPersistStats(incrementVisit: boolean): Promise<PublicStatsSnapshot> {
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

  // Persist snapshot without blocking GET latency; await on explicit POST visit increment
  const persistPromise = incrementVisit
    ? supabase
        .from("site_stats")
        .update({
          subdomains_created: subdomains,
          dns_records_managed: dnsRecords,
          active_users: users,
          updated_at: updatedAt,
        })
        .eq("id", "global")
    : supabase.from("site_stats").upsert(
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

  if (incrementVisit) {
    await persistPromise;
  } else {
    void Promise.resolve(persistPromise).catch(() => {});
  }

  const snapshot: PublicStatsSnapshot = {
    subdomains,
    dnsRecords,
    users,
    websiteVisits,
    uptime: 99.9,
    updatedAt,
  };
  cachedPublicStats = snapshot;
  cachedPublicStatsExpiresAt = Date.now() + STATS_CACHE_TTL_MS;
  return snapshot;
}

export async function GET() {
  try {
    const now = Date.now();
    if (cachedPublicStats && now < cachedPublicStatsExpiresAt) {
      return NextResponse.json(cachedPublicStats, {
        headers: { "Cache-Control": "public, s-maxage=30, stale-while-revalidate=60" },
      });
    }

    if (!inFlightPublicStats) {
      inFlightPublicStats = computeAndPersistStats(false).finally(() => {
        inFlightPublicStats = null;
      });
    }

    const stats = await inFlightPublicStats;
    return NextResponse.json(stats, {
      headers: { "Cache-Control": "public, s-maxage=30, stale-while-revalidate=60" },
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
