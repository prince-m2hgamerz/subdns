import { NextRequest, NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";
import { authorizeTokenScope, resolveAuthContext } from "@/lib/get-user-id";
import { checkPlanFeature } from "@/lib/subscription";
import { assertSafePublicTarget } from "@/lib/url-safety";

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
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

  const { id } = await params;

  const { data } = await supabase
    .from("webhooks")
    .select("*")
    .eq("id", id)
    .eq("user_id", userId)
    .single();

  if (!data) {
    return NextResponse.json({ error: "Webhook not found" }, { status: 404 });
  }

  return NextResponse.json(data);
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await resolveAuthContext(req);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  const scope = await authorizeTokenScope(
    auth.context,
    { resource: "webhooks", operation: "DELETE" },
    req,
  );
  if (!scope.allowed) {
    return NextResponse.json({ error: scope.error }, { status: scope.status });
  }
  const userId = auth.context.userId;

  const { id } = await params;

  const { error } = await supabase
    .from("webhooks")
    .delete()
    .eq("id", id)
    .eq("user_id", userId);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ success: true });
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await resolveAuthContext(req);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  const scope = await authorizeTokenScope(
    auth.context,
    { resource: "webhooks", operation: "UPDATE" },
    req,
  );
  if (!scope.allowed) {
    return NextResponse.json({ error: scope.error }, { status: scope.status });
  }
  const userId = auth.context.userId;

  const { id } = await params;
  const gate = await checkPlanFeature(userId, "webhooks");
  if (!gate.ok) {
    return NextResponse.json({ error: gate.error }, { status: 403 });
  }
  const body = await req.json();
  const update: Record<string, unknown> = {};

  if (body.url !== undefined) {
    const targetCheck = await assertSafePublicTarget(String(body.url), {
      requireHttps: true,
    });
    if (!targetCheck.ok) {
      return NextResponse.json({ error: targetCheck.error }, { status: 400 });
    }
    update.url = targetCheck.url.toString();
  }
  if (body.events !== undefined) {
    if (!Array.isArray(body.events) || body.events.length === 0) {
      return NextResponse.json({ error: "At least one event is required" }, { status: 400 });
    }
    update.events = body.events;
  }
  if (body.is_active !== undefined) {
    update.is_active = Boolean(body.is_active);
  } else if (body.active !== undefined) {
    update.is_active = Boolean(body.active);
  }
  if (body.secret !== undefined) {
    update.secret = body.secret || null;
  }
  if (body.max_retries !== undefined) {
    const retries = Number(body.max_retries);
    if (retries < 0 || retries > 10) {
      return NextResponse.json({ error: "max_retries must be between 0 and 10" }, { status: 400 });
    }
    update.max_retries = retries;
  }
  if (body.regen_secret === true) {
    const { generateWebhookSecret } = await import("@/lib/webhooks");
    update.secret = generateWebhookSecret();
  }

  const { data, error } = await supabase
    .from("webhooks")
    .update(update)
    .eq("id", id)
    .eq("user_id", userId)
    .select()
    .maybeSingle();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  if (!data) {
    return NextResponse.json({ error: "Webhook not found" }, { status: 404 });
  }

  return NextResponse.json(data);
}
