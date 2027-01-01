import { NextRequest, NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";
import { generateApiKey } from "@/lib/utils";
import { logActivity } from "@/lib/activity";
import { getUserId } from "@/lib/get-user-id";
import { getEffectiveUserPlan } from "@/lib/subscription";
import { planLimitResponse } from "@/lib/limit-errors";
import { notify } from "@/lib/notifications";

export async function GET(req: NextRequest) {
  const userId = await getUserId(req);
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const effective = await getEffectiveUserPlan(userId);
  const { data: keys } = await supabase
    .from("api_keys")
    .select("id, name, key, scopes, description, expires_at, last_used, created_at")
    .eq("user_id", userId)
    .order("created_at", { ascending: false });

  const mapped = (keys ?? []).map((k) => ({
    id: k.id,
    name: k.name,
    key: `${k.key.slice(0, 12)}...`,
    scopes: k.scopes ?? [],
    description: k.description ?? "",
    expiresAt: k.expires_at,
    lastUsed: k.last_used,
    createdAt: k.created_at,
  }));

  return NextResponse.json({
    keys: mapped,
    limit: effective.plan.maxApiKeys,
    plan: effective.plan.name,
  });
}

export async function POST(req: NextRequest) {
  const userId = await getUserId(req);
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { name, scopes, description, expiresAt } = await req.json();
  if (!name) {
    return NextResponse.json({ error: "Name is required" }, { status: 400 });
  }

  const effective = await getEffectiveUserPlan(userId);
  const plan = effective.plan;

  const { count: apiKeyCount } = await supabase
    .from("api_keys")
    .select("*", { count: "exact", head: true })
    .eq("user_id", userId);

  if ((apiKeyCount ?? 0) >= plan.maxApiKeys) {
    return planLimitResponse({
      resource: "API Keys",
      item: "api_key",
      service: "Developer API Keys",
      current: apiKeyCount ?? plan.maxApiKeys,
      limit: plan.maxApiKeys,
      planName: plan.name,
    });
  }

  const key = `subdns_${generateApiKey()}`;

  const validScopes = Array.isArray(scopes) ? scopes : [];
  const insertData: Record<string, unknown> = {
    name,
    key,
    user_id: userId,
    scopes: validScopes.length > 0 ? validScopes : null,
    description: description ?? "",
    expires_at: expiresAt ?? null,
  };
  // Remove null values so defaults apply
  Object.keys(insertData).forEach((k) => insertData[k] == null && delete insertData[k]);

  const { data: apiKey } = await supabase
    .from("api_keys")
    .insert(insertData)
    .select("id, name, key")
    .single();

  await logActivity({
    userId,
    event: "API_KEY_CREATED",
    metadata: JSON.stringify({ keyId: apiKey!.id, name }),
    ip: req.headers.get("x-forwarded-for") || "",
    userAgent: req.headers.get("user-agent") || "",
  });

  try { await notify(userId, "api_key_created", { keyName: name, name }); } catch {}

  return NextResponse.json({ key: apiKey!.key }, { status: 201 });
}
