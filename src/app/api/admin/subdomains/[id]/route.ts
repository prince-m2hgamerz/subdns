import { NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";
import { requireAdmin } from "@/lib/admin-auth-guard";
import { deleteDnsRecord } from "@/lib/cloudflare";
import { logActivity } from "@/lib/activity";
import { isCloudflareRecordMissingError } from "@/lib/dns-validation";
import { deleteSubdomainRows } from "@/lib/subdomain-delete";
import { restoreSubdomainFromSuspension, takedownSubdomainRecords } from "@/lib/url-reputation";
import { cleanupDomainVerificationsForSubdomains } from "@/lib/platform-verifications";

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
  } else if (
    currentSub.status !== "SUSPENDED" &&
    updateData.status === "SUSPENDED"
  ) {
    await takedownSubdomainRecords({
      supabase,
      subdomainId: id,
    });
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

  const { data: rootDomain } = await supabase
    .from("root_domains")
    .select("zone_id")
    .eq("domain", subdomain.domain)
    .maybeSingle();
  const zoneId =
    typeof rootDomain?.zone_id === "string" && rootDomain.zone_id.trim()
      ? rootDomain.zone_id.trim()
      : "";
  if (!zoneId) {
    return NextResponse.json(
      {
        error: `Cloudflare zone_id is not configured for domain "${subdomain.domain}". Subdomain deletion refused.`,
      },
      { status: 422 },
    );
  }

  const cfIds = new Set<string>();
  if (subdomain.cloudflare_id) cfIds.add(subdomain.cloudflare_id);
  for (const record of subdomain.dns_records || []) {
    if (record.cloudflare_id) cfIds.add(record.cloudflare_id);
  }
  for (const cfId of cfIds) {
    try {
      await deleteDnsRecord(cfId, zoneId);
    } catch (err) {
      if (!isCloudflareRecordMissingError(err)) {
        const message = err instanceof Error ? err.message : "Failed to delete Cloudflare record";
        return NextResponse.json({ error: message }, { status: 502 });
      }
    }
  }

  await cleanupDomainVerificationsForSubdomains({
    subdomainIds: [id],
    mode: "delete",
    deleteDnsRecord,
  });

  const dbDel = await deleteSubdomainRows([id]);
  if (!dbDel.ok) {
    return NextResponse.json({ error: dbDel.error }, { status: 500 });
  }

  await logActivity({
    userId: auth.userId!,
    event: "ADMIN_SUBDOMAIN_DELETED",
    metadata: { subdomainId: id, domain: subdomain.full_domain },
    ip: req.headers.get("x-forwarded-for") ?? undefined,
    userAgent: req.headers.get("user-agent") ?? undefined,
  });

  return NextResponse.json({ success: true });
}
