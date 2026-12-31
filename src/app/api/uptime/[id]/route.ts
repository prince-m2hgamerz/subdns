import { NextRequest, NextResponse } from "next/server";
import { getUserId } from "@/lib/get-user-id";
import { checkPlanFeature } from "@/lib/subscription";
import { deleteMonitor, toggleMonitor, updateMonitor, runCheck, getRecentChecks } from "@/lib/uptime";
import { supabase } from "@/lib/supabase";
import { notify } from "@/lib/notifications";

async function resolveMonitorAccess(monitorId: string, actorUserId: string) {
  const [{ data: actor }, { data: monitor }] = await Promise.all([
    supabase.from("users").select("role").eq("id", actorUserId).maybeSingle(),
    supabase
      .from("uptime_monitors")
      .select("id, user_id, subdomains(name, domain)")
      .eq("id", monitorId)
      .maybeSingle(),
  ]);

  if (!monitor) {
    return { allowed: false as const, status: 404 as const };
  }

  const isAdmin = actor?.role === "ADMIN" || actor?.role === "SUPER_ADMIN";
  const isOwner = monitor.user_id === actorUserId;
  if (!isOwner && !isAdmin) {
    return { allowed: false as const, status: 403 as const };
  }

  return { allowed: true as const, ownerId: monitor.user_id, monitor };
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const userId = await getUserId(req);
  if (!userId) return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
  const { id } = await params;

  const access = await resolveMonitorAccess(id, userId);
  if (!access.allowed) {
    return NextResponse.json({ success: false, error: "Not found" }, { status: access.status });
  }

  const ok = await deleteMonitor(id, access.ownerId);
  if (!ok) return NextResponse.json({ success: false, error: "Not found" }, { status: 404 });
  return NextResponse.json({ success: true });
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const userId = await getUserId(req);
  if (!userId) return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
  const { id } = await params;

  const featureGate = await checkPlanFeature(userId, "uptime");
  if (!featureGate.ok) {
    return NextResponse.json({ success: false, error: featureGate.error }, { status: 403 });
  }

  const access = await resolveMonitorAccess(id, userId);
  if (!access.allowed) {
    return NextResponse.json({ success: false, error: "Not found" }, { status: access.status });
  }

  try {
    const body = await req.json();
    const keys = Object.keys(body);
    if (keys.length === 0 || (keys.length === 1 && keys[0] === "toggle")) {
      const ok = await toggleMonitor(id, access.ownerId);
      if (!ok) return NextResponse.json({ success: false, error: "Not found" }, { status: 404 });
      return NextResponse.json({ success: true });
    }
    const allowed = ["label", "url", "check_interval", "timeout", "is_active"];
    const fields: Record<string, unknown> = {};
    for (const key of allowed) {
      if (key in body) fields[key] = body[key];
    }
    const ok = await updateMonitor(id, access.ownerId, fields);
    if (!ok) return NextResponse.json({ success: false, error: "Invalid fields or not found" }, { status: 400 });
    return NextResponse.json({ success: true, fields });
  } catch {
    const ok = await toggleMonitor(id, access.ownerId);
    if (!ok) return NextResponse.json({ success: false, error: "Not found" }, { status: 404 });
    return NextResponse.json({ success: true });
  }
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const userId = await getUserId(req);
  if (!userId) return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
  const { id } = await params;

  const featureGate = await checkPlanFeature(userId, "uptime");
  if (!featureGate.ok) {
    return NextResponse.json({ success: false, error: featureGate.error }, { status: 403 });
  }

  const access = await resolveMonitorAccess(id, userId);
  if (!access.allowed) {
    return NextResponse.json({ success: false, error: "Not found" }, { status: access.status });
  }

  const result = await runCheck(id);
  const checks = await getRecentChecks(id, 10);

  if (result.status === "DOWN" && access.monitor.subdomains) {
    const sub = Array.isArray(access.monitor.subdomains)
      ? (access.monitor.subdomains as { name: string; domain: string }[])[0]
      : (access.monitor.subdomains as { name: string; domain: string });
    if (sub) {
      try {
        await notify(access.ownerId, "subdomain_down", {
          name: sub.name,
          domain: sub.domain,
          statusCode: result.statusCode ?? 0,
          checkedAt: new Date().toISOString(),
        });
      } catch {}
    }
  }

  return NextResponse.json({
    success: true,
    check: result,
    recentChecks: checks.map((c) => ({
      id: c.id,
      status: c.status,
      statusCode: c.status_code,
      responseTimeMs: c.response_time_ms,
      errorMessage: c.error_message,
      checkedAt: c.checked_at,
    })),
  });
}
