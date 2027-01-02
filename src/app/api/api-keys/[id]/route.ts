import { NextRequest, NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";
import { resolveAuthContext, sanitizeDnsPolicy } from "@/lib/get-user-id";
import { logActivity } from "@/lib/activity";
import { notify } from "@/lib/notifications";

export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await resolveAuthContext(req);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  if (auth.context.authType === "api_key" && !auth.context.isUnrestricted) {
    return NextResponse.json(
      { error: "Scoped API keys cannot modify API key permissions" },
      { status: 403 },
    );
  }
  const userId = auth.context.userId;

  const { id } = await params;
  const { name, scopes, description, expiresAt, applicationName, dnsPolicy, revoked } = await req.json();

  const { data: key } = await supabase
    .from("api_keys")
    .select("id, user_id")
    .eq("id", id)
    .single();

  if (!key || key.user_id !== userId) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const update: Record<string, unknown> = {};
  if (name !== undefined) update.name = name;
  if (scopes !== undefined) update.scopes = scopes;
  if (description !== undefined) update.description = description;
  if (expiresAt !== undefined) update.expires_at = expiresAt;
  if (applicationName !== undefined) {
    update.application_name = typeof applicationName === "string" ? applicationName.trim().slice(0, 80) : "";
  }
  if (dnsPolicy !== undefined) {
    update.dns_policy = sanitizeDnsPolicy(dnsPolicy);
  }
  if (revoked === true) {
    update.revoked_at = new Date().toISOString();
  } else if (revoked === false) {
    update.revoked_at = null;
  }

  if (Object.keys(update).length > 0) {
    await supabase.from("api_keys").update(update).eq("id", id);
  }

  await logActivity({
    userId,
    event: revoked === true ? "API_KEY_REVOKED" : "API_KEY_UPDATED",
    metadata: JSON.stringify({ keyId: id, revoked: revoked === true }),
    ip: req.headers.get("x-forwarded-for") || "",
    userAgent: req.headers.get("user-agent") || "",
  });

  return NextResponse.json({ success: true });
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await resolveAuthContext(req);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  if (auth.context.authType === "api_key" && !auth.context.isUnrestricted) {
    return NextResponse.json(
      { error: "Scoped API keys cannot delete API keys" },
      { status: 403 },
    );
  }
  const userId = auth.context.userId;

  const { id } = await params;

  const { data: key } = await supabase
    .from("api_keys")
    .select("id, name, user_id")
    .eq("id", id)
    .single();

  if (!key || key.user_id !== userId) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  await supabase.from("api_keys").delete().eq("id", id);

  await logActivity({
    userId,
    event: "API_KEY_DELETED",
    metadata: JSON.stringify({ keyId: id, name: key.name }),
    ip: req.headers.get("x-forwarded-for") || "",
    userAgent: req.headers.get("user-agent") || "",
  });

  try { await notify(userId, "api_key_deleted", { keyName: key.name }); } catch {}

  return NextResponse.json({ success: true });
}
