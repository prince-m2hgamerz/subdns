import { NextRequest, NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";
import { authorizeTokenScope, resolveAuthContext } from "@/lib/get-user-id";
import { checkPlanFeature, getEffectiveUserPlan } from "@/lib/subscription";
import { planLimitResponse } from "@/lib/limit-errors";
import { assertSafePublicTarget } from "@/lib/url-safety";

export async function GET(req: NextRequest) {
  const auth = await resolveAuthContext(req);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  const scope = await authorizeTokenScope(
    auth.context,
    { resource: "webhooks", operation: "READ" },
    req,
  );
  if (!scope.allowed) {
    return NextResponse.json({ error: scope.error }, { status: scope.status });
  }
  const userId = auth.context.userId;

  const effective = await getEffectiveUserPlan(userId);
  const { data } = await supabase
    .from("webhooks")
    .select("*")
    .eq("user_id", userId)
    .order("created_at", { ascending: false });

  return NextResponse.json({
    webhooks: data || [],
    total: data?.length || 0,
    limit: effective.plan.maxWebhooks,
    allowed: effective.plan.allowWebhooks && effective.plan.maxWebhooks > 0,
    plan: effective.plan.id,
  });
}

export async function POST(req: NextRequest) {
  const auth = await resolveAuthContext(req);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  const scope = await authorizeTokenScope(
    auth.context,
    { resource: "webhooks", operation: "CREATE" },
    req,
  );
  if (!scope.allowed) {
    return NextResponse.json({ error: scope.error }, { status: scope.status });
  }
  const userId = auth.context.userId;

  const gate = await checkPlanFeature(userId, "webhooks");
  if (!gate.ok) {
    return NextResponse.json(
      {
        error: gate.error,
        code: gate.code,
        resource: gate.resource,
        item: gate.item,
        service: gate.service,
        upgradeUrl: gate.upgradeUrl,
      },
      { status: 403 },
    );
  }

  const { url, events, secret, max_retries } = await req.json();

  if (!url || typeof url !== "string") {
    return NextResponse.json({ error: "URL is required" }, { status: 400 });
  }

  const targetCheck = await assertSafePublicTarget(url, { requireHttps: true });
  if (!targetCheck.ok) {
    return NextResponse.json({ error: targetCheck.error }, { status: 400 });
  }

  if (!events || !Array.isArray(events) || events.length === 0) {
    return NextResponse.json({ error: "At least one event is required" }, { status: 400 });
  }

  const limit = gate.plan.maxWebhooks;
  const { count } = await supabase
    .from("webhooks")
    .select("*", { count: "exact", head: true })
    .eq("user_id", userId);

  if (count !== null && count >= limit) {
    return planLimitResponse({
      resource: "Webhooks",
      item: "webhook",
      service: "Webhook Notifications",
      current: count,
      limit,
      planName: gate.plan.name,
    });
  }

  const { data, error } = await supabase
    .from("webhooks")
    .insert({
      user_id: userId,
      url: targetCheck.url.toString(),
      events,
      secret: secret || null,
      max_retries: max_retries ?? 3,
    })
    .select()
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json(data, { status: 201 });
}
