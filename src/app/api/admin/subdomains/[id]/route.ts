import { NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";
import { requireAdmin } from "@/lib/admin-auth-guard";
import { deleteDnsRecord } from "@/lib/cloudflare";
import { logActivity } from "@/lib/activity";
import { restoreSubdomainFromSuspension } from "@/lib/url-reputation";

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdmin();
  if (!auth.allowed) return auth.response;

  const { id } = await params;
  const body = await req.json();
  if (typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const { data: currentSub } = await supabase
    .from("subdomains")
    .select("id, status")
    .eq("id", id)
    .maybeSingle();

  if (!currentSub) {
    return NextResponse.json({ error: "Subdomain not found" }, { status: 404 });
  }

  const requestedAction = typeof body.action === "string" ? body.action.trim().toLowerCase() : "";
  const VALID_STATUSES = ["ACTIVE", "SUSPENDED", "PENDING"];
  const updateData: Record<string, unknown> = {};
  if (body.status) {
    if (!VALID_STATUSES.includes(body.status)) {
      return NextResponse.json({ error: "Invalid status" }, { status: 400 });
    }
    if (typeof body.status !== "string" || body.status.length > 20) {
      return NextResponse.json({ error: "Invalid status" }, { status: 400 });
    }
    updateData.status = body.status;
  }
  if (body.domain) {
    if (typeof body.domain !== "string" || body.domain.length < 1 || body.domain.length > 253) {
      return NextResponse.json({ error: "Invalid domain" }, { status: 400 });
    }
    if (!/^[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(body.domain)) {
      return NextResponse.json({ error: "Invalid domain format" }, { status: 400 });
    }
    updateData.domain = body.domain;
  }

  if (requestedAction === "restore") {
    updateData.status = "ACTIVE";
  }

  if (Object.keys(updateData).length === 0) {
    return NextResponse.json({ error: "No valid fields to update" }, { status: 400 });
  }

  let restoredRecords = 0;
  if (
    currentSub.status === "SUSPENDED" &&
    (updateData.status === "ACTIVE" || requestedAction === "restore")
  ) {
    const restoreRes = await restoreSubdomainFromSuspension(id, {
      actorUserId: auth.userId ?? undefined,
      reason:
        typeof body.reason === "string" && body.reason.trim()
          ? body.reason.trim()
          : "Admin restored suspended subdomain",
    });
    if (!restoreRes.ok) {
      return NextResponse.json(
        { error: restoreRes.error || "Failed to restore suspended subdomain" },
        { status: 500 },
      );
    }
    restoredRecords = restoreRes.restoredRecords;
    delete updateData.status;
  }

  const { data: subdomain } =
    Object.keys(updateData).length > 0
      ? await supabase
          .from("subdomains")
          .update(updateData)
          .eq("id", id)
          .select("*, user:users(email, name)")
          .single()
      : await supabase
          .from("subdomains")
          .select("*, user:users(email, name)")
          .eq("id", id)
          .single();

  if (!subdomain) {
    return NextResponse.json({ error: "Subdomain not found" }, { status: 404 });
  }

  const { created_at, cloudflare_id, full_domain, user_id, ...rest } = subdomain;

  return NextResponse.json({
    ...rest,
    fullDomain: full_domain,
    cloudflareId: cloudflare_id,
    userId: user_id,
    createdAt: created_at,
    restoredRecords,
  });
}

export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdmin();
  if (!auth.allowed) return auth.response;

  const { id } = await params;

  const { data: subdomain } = await supabase
    .from("subdomains")
    .select("*, dns_records(*)")
    .eq("id", id)
    .single();

  if (!subdomain) {
    return NextResponse.json({ error: "Subdomain not found" }, { status: 404 });
  }

  if (subdomain.cloudflare_id) {
    try { await deleteDnsRecord(subdomain.cloudflare_id); } catch { }
  }

  for (const record of subdomain.dns_records) {
    if (record.cloudflare_id) {
      try { await deleteDnsRecord(record.cloudflare_id); } catch { }
    }
  }

  await supabase.from("dns_records").delete().eq("subdomain_id", id);
  await supabase.from("subdomains").delete().eq("id", id);

  await logActivity({
    userId: auth.userId!,
    event: "ADMIN_SUBDOMAIN_DELETED",
    metadata: { subdomainId: id, domain: subdomain.full_domain },
    ip: req.headers.get("x-forwarded-for") ?? undefined,
    userAgent: req.headers.get("user-agent") ?? undefined,
  });

  return NextResponse.json({ success: true });
}
