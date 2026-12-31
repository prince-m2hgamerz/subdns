import { NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";
import { notify } from "@/lib/notifications";
import { requireAdmin } from "@/lib/admin-auth-guard";

const VALID_PLANS = new Set(["BRONZE", "SILVER", "GOLD"]);

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdmin();
  if (!auth.allowed) return auth.response;

  const { id } = await params;
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;

  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Invalid request payload" }, { status: 400 });
  }

  const touchesRoleOrBan = body.banned !== undefined || body.role !== undefined;
  if (id === auth.userId && touchesRoleOrBan) {
    return NextResponse.json(
      { error: "Cannot modify your own admin role or ban status" },
      { status: 400 },
    );
  }

  const { data: targetUser, error: lookupError } = await supabase
    .from("users")
    .select("id, role, plan, is_banned")
    .eq("id", id)
    .maybeSingle();

  if (lookupError || !targetUser) {
    return NextResponse.json({ error: "User not found" }, { status: 404 });
  }

  if (
    (targetUser.role === "SUPER_ADMIN" || targetUser.role === "ADMIN") &&
    auth.role !== "SUPER_ADMIN" &&
    touchesRoleOrBan
  ) {
    return NextResponse.json(
      { error: "Only a Super Admin can modify an Admin or Super Admin role/ban status" },
      { status: 403 },
    );
  }

  if (targetUser.role === "SUPER_ADMIN" && auth.role !== "SUPER_ADMIN") {
    return NextResponse.json(
      { error: "Only a Super Admin can modify a Super Admin account" },
      { status: 403 },
    );
  }

  const updateData: Record<string, unknown> = {};
  if (typeof body.banned === "boolean") updateData.is_banned = body.banned;
  if (body.role !== undefined) {
    if (body.role === "SUPER_ADMIN") {
      return NextResponse.json(
        { error: "SUPER_ADMIN role cannot be assigned via API" },
        { status: 403 },
      );
    }
    if (body.role === "USER" || body.role === "ADMIN") {
      updateData.role = body.role;
    } else {
      return NextResponse.json({ error: "Invalid role value" }, { status: 400 });
    }
  }
  if (body.plan !== undefined) {
    if (typeof body.plan !== "string") {
      return NextResponse.json({ error: "Invalid plan" }, { status: 400 });
    }
    const normalizedPlan = body.plan.trim().toUpperCase();
    if (!VALID_PLANS.has(normalizedPlan)) {
      return NextResponse.json({ error: `Invalid plan: ${body.plan}` }, { status: 400 });
    }
    updateData.plan = normalizedPlan;
  }

  if (Object.keys(updateData).length === 0) {
    return NextResponse.json({ error: "No valid fields to update" }, { status: 400 });
  }

  const { data: user, error: updateError } = await supabase
    .from("users")
    .update(updateData)
    .eq("id", id)
    .select("id, name, email, role, is_banned, created_at, plan")
    .single();

  if (updateError || !user) {
    return NextResponse.json(
      { error: updateError?.message || "Failed to update user" },
      { status: 400 },
    );
  }

  if (body.banned === true && !targetUser.is_banned) {
    try {
      await notify(id, "account_banned", {});
    } catch {}
  } else if (body.banned === false && targetUser.is_banned) {
    try {
      await notify(id, "account_unbanned", {});
    } catch {}
  }

  if (typeof updateData.plan === "string" && updateData.plan !== targetUser.plan) {
    const nowIso = new Date().toISOString();
    // Keep subscriptions table synchronized with admin-assigned plan for strict server enforcement
    await supabase
      .from("subscriptions")
      .update({ status: "CANCELLED", updated_at: nowIso })
      .eq("user_id", id)
      .eq("status", "ACTIVE");

    if (updateData.plan !== "BRONZE") {
      const expiresIso = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
      await supabase.from("subscriptions").insert({
        order_id: `ADMIN-${Date.now()}-${id.slice(0, 6)}`,
        user_id: id,
        plan: updateData.plan,
        order_amount: 0,
        paid_amount: 0,
        status: "ACTIVE",
        paid_at: nowIso,
        expires_at: expiresIso,
      });
    }

    try {
      await notify(id, "plan_changed", {
        oldPlan: targetUser.plan,
        plan: updateData.plan,
      });
    } catch {}
  }

  const { count } = await supabase
    .from("subdomains")
    .select("*", { count: "exact", head: true })
    .eq("user_id", id);

  return NextResponse.json({
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    plan: user.plan,
    isBanned: user.is_banned,
    createdAt: user.created_at,
    _count: { subdomains: count ?? 0 },
  });
}
