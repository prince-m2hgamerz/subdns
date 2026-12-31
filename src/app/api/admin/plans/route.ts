import { NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";
import { getLivePlans, invalidatePlanConfigCache } from "@/lib/plans-server";
import { requireAdmin } from "@/lib/admin-auth-guard";

const VALID_PLANS = ["BRONZE", "SILVER", "GOLD"] as const;

export async function GET() {
  const auth = await requireAdmin();
  if (!auth.allowed) return auth.response;

  const merged = await getLivePlans();
  return NextResponse.json({ plans: merged });
}

export async function PUT(req: Request) {
  const auth = await requireAdmin();
  if (!auth.allowed) return auth.response;

  const body = await req.json();
  const {
    planId,
    name,
    description,
    price,
    features,
    maxSubdomains,
    maxDnsRecords,
    maxApiKeys,
    maxWebhooks,
    maxCustomDomains,
    maxUptimeMonitors,
    activityRetentionDays,
  } = body;

  if (!planId) {
    return NextResponse.json({ error: "planId is required" }, { status: 400 });
  }

  const planIdUpper = (planId as string).toUpperCase();
  if (!(VALID_PLANS as readonly string[]).includes(planIdUpper)) {
    return NextResponse.json({ error: "Invalid plan" }, { status: 400 });
  }

  const numericPrice = Number(price);
  if (!Number.isFinite(numericPrice) || numericPrice < 0) {
    return NextResponse.json({ error: "Invalid price" }, { status: 400 });
  }

  const cleanFeatures = Array.isArray(features)
    ? features.filter((f: unknown) => typeof f === "string" && f.trim())
    : [];

  const toOptionalInt = (v: unknown) => {
    if (v === undefined || v === null || v === "") return undefined;
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 ? Math.floor(n) : undefined;
  };

  const payload: Record<string, unknown> = {
    name,
    description,
    price: numericPrice,
    features: cleanFeatures,
  };

  const limitMap: Record<string, number | undefined> = {
    max_subdomains: toOptionalInt(maxSubdomains),
    max_dns_records: toOptionalInt(maxDnsRecords),
    max_api_keys: toOptionalInt(maxApiKeys),
    max_webhooks: toOptionalInt(maxWebhooks),
    max_custom_domains: toOptionalInt(maxCustomDomains),
    max_uptime_monitors: toOptionalInt(maxUptimeMonitors),
    activity_retention_days: toOptionalInt(activityRetentionDays),
  };
  for (const [k, v] of Object.entries(limitMap)) {
    if (v !== undefined) payload[k] = v;
  }

  const { data: existing } = await supabase
    .from("plan_configs")
    .select("id")
    .eq("plan_id", planIdUpper)
    .maybeSingle();

  let result;
  if (existing) {
    result = await supabase
      .from("plan_configs")
      .update({
        ...payload,
        updated_at: new Date().toISOString(),
      })
      .eq("plan_id", planIdUpper);
  } else {
    result = await supabase.from("plan_configs").insert({
      plan_id: planIdUpper,
      ...payload,
    });
  }

  if (result.error) {
    return NextResponse.json({ error: result.error.message }, { status: 500 });
  }

  invalidatePlanConfigCache();
  return NextResponse.json({ success: true });
}
