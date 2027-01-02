import { NextRequest, NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";
import { generateApiKey } from "@/lib/utils";
import { logActivity } from "@/lib/activity";
import { hashApiKey, resolveAuthContext, sanitizeDnsPolicy } from "@/lib/get-user-id";
import { getEffectiveUserPlan } from "@/lib/subscription";
import { planLimitResponse } from "@/lib/limit-errors";
import { notify } from "@/lib/notifications";

export async function GET(req: NextRequest) {
  const auth = await resolveAuthContext(req);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  const userId = auth.context.userId;

  const effective = await getEffectiveUserPlan(userId);
  const { data: keys } = await supabase
    .from("api_keys")
    .select("*")
    .eq("user_id", userId)
    .order("created_at", { ascending: false });

  const mapped = ((keys ?? []) as Array<Record<string, unknown>>).map((k) => {
    const rawPreview = typeof k.key_prefix === "string" && k.key_prefix
      ? `${k.key_prefix}...`
      : typeof k.key === "string" && k.key
        ? `${k.key.slice(0, 12)}...`
        : "sdns_***...";
    return {
      id: k.id,
      name: k.name,
      key: rawPreview,
      keyPrefix: k.key_prefix || (typeof k.key === "string" ? k.key.slice(0, 12) : "sdns_"),
      applicationName: (k.application_name as string) || "",
      scopes: Array.isArray(k.scopes) ? k.scopes : [],
      dnsPolicy: sanitizeDnsPolicy(k.dns_policy),
      description: (k.description as string) ?? "",
      expiresAt: (k.expires_at as string | null) ?? null,
      revokedAt: (k.revoked_at as string | null) ?? null,
      lastUsed: (k.last_used as string | null) ?? null,
      createdAt: k.created_at,
    };
  });

  return NextResponse.json({
    keys: mapped,
    limit: effective.plan.maxApiKeys,
    plan: effective.plan.name,
  });
}

export async function POST(req: NextRequest) {
  const auth = await resolveAuthContext(req);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  if (auth.context.authType === "api_key" && !auth.context.isUnrestricted) {
    return NextResponse.json(
      { error: "Scoped API keys cannot create additional API keys" },
      { status: 403 },
    );
  }
  const userId = auth.context.userId;

  const { name, scopes, description, expiresAt, applicationName, dnsPolicy } = await req.json();
  if (!name) {
    return NextResponse.json({ error: "Name is required" }, { status: 400 });
  }

  const effective = await getEffectiveUserPlan(userId);
  const plan = effective.plan;

  const { count: apiKeyCount } = await supabase
    .from("api_keys")
    .select("*", { count: "exact", head: true })
    .eq("user_id", userId)
    .is("revoked_at", null);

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

  const rawKey = `subdns_${generateApiKey()}`;
  const keyHash = hashApiKey(rawKey);
  const keyPrefix = rawKey.slice(0, 12);
  // Store a non-recoverable sentinel in legacy `key` so plaintext secrets are not persisted while NOT NULL/UNIQUE constraints remain satisfied
  const legacySentinel = `${keyPrefix}__hashed_${keyHash.slice(0, 16)}`;

  const validScopes = Array.isArray(scopes)
    ? scopes.filter((s): s is string => typeof s === "string" && s.trim().length > 0)
    : [];
  const cleanPolicy = sanitizeDnsPolicy(dnsPolicy);
  const cleanAppName = typeof applicationName === "string" ? applicationName.trim().slice(0, 80) : "";

  const insertData: Record<string, unknown> = {
    name,
    key: legacySentinel,
    key_hash: keyHash,
    key_prefix: keyPrefix,
    user_id: userId,
    scopes: validScopes.length > 0 ? validScopes : null,
    application_name: cleanAppName || null,
    dns_policy: Object.keys(cleanPolicy).length > 0 ? cleanPolicy : null,
    description: description ?? "",
    expires_at: expiresAt ?? null,
  };
  Object.keys(insertData).forEach((k) => insertData[k] == null && delete insertData[k]);

  let insertResult = await supabase
    .from("api_keys")
    .insert(insertData)
    .select("id, name")
    .single();

  // Compatibility fallback if migration 021 hasn't added new columns on an older DB
  if (insertResult.error && /column .* does not exist/i.test(insertResult.error.message || "")) {
    const fallbackData: Record<string, unknown> = {
      name,
      key: rawKey,
      user_id: userId,
      scopes: validScopes.length > 0 ? validScopes : null,
      description: description ?? "",
      expires_at: expiresAt ?? null,
    };
    Object.keys(fallbackData).forEach((k) => fallbackData[k] == null && delete fallbackData[k]);
    insertResult = await supabase.from("api_keys").insert(fallbackData).select("id, name").single();
  }

  const apiKey = insertResult.data;
  if (!apiKey) {
    return NextResponse.json({ error: insertResult.error?.message || "Failed to create API key" }, { status: 500 });
  }

  await logActivity({
    userId,
    event: "API_KEY_CREATED",
    metadata: JSON.stringify({
      keyId: apiKey.id,
      name,
      applicationName: cleanAppName || undefined,
      scoped: validScopes.length > 0 || Object.keys(cleanPolicy).length > 0,
    }),
    ip: req.headers.get("x-forwarded-for") || "",
    userAgent: req.headers.get("user-agent") || "",
  });

  try { await notify(userId, "api_key_created", { keyName: name, name }); } catch {}

  return NextResponse.json({
    id: apiKey.id,
    key: rawKey,
    keyPrefix,
    applicationName: cleanAppName,
    dnsPolicy: cleanPolicy,
  }, { status: 201 });
}
