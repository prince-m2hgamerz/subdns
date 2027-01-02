import { NextRequest, NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";
import { deleteDnsRecord } from "@/lib/cloudflare";
import { logActivity } from "@/lib/activity";
import { authorizeTokenScope, resolveAuthContext } from "@/lib/get-user-id";
import { deleteSubdomainRows } from "@/lib/subdomain-delete";
import { cleanupDomainVerificationsForSubdomains } from "@/lib/platform-verifications";

export async function POST(req: NextRequest) {
  const auth = await resolveAuthContext(req);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  const userId = auth.context.userId;

  const { ids } = await req.json();

  if (!Array.isArray(ids) || ids.length === 0) {
    return NextResponse.json({ error: "ids array is required" }, { status: 400 });
  }

  const { data: subdomains } = await supabase
    .from("subdomains")
    .select("*, dns_records(*)")
    .in("id", ids)
    .eq("user_id", userId);

  if (!subdomains || subdomains.length === 0) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const foundIds = new Set(subdomains.map((s) => s.id));
  const missing = ids.filter((id) => !foundIds.has(id));
  if (missing.length > 0) {
    return NextResponse.json({ error: "Some subdomains not found", missing }, { status: 404 });
  }

  const { data: rootDomains } = await supabase.from("root_domains").select("domain, zone_id");
  const zoneByDomain = new Map(
    (rootDomains ?? []).map((r) => [String(r.domain).toLowerCase(), r.zone_id as string | undefined]),
  );

  for (const subdomain of subdomains) {
    if (subdomain.status === "SUSPENDED") {
      return NextResponse.json(
        { error: "Suspended subdomains cannot be deleted." },
        { status: 403 },
      );
    }
    const rawZoneId = zoneByDomain.get(String(subdomain.domain).toLowerCase());
    const zoneId = typeof rawZoneId === "string" ? rawZoneId.trim() : "";
    if (!zoneId) {
      return NextResponse.json(
        {
          error: `Cloudflare zone_id is not configured for domain "${subdomain.domain}". Subdomain deletion refused.`,
        },
        { status: 422 },
      );
    }
    const perm = await authorizeTokenScope(auth.context, {
      resource: "subdomains",
      operation: "DELETE",
      zoneId: zoneId ?? null,
      domain: subdomain.domain,
      hostname: `${subdomain.name}.${subdomain.domain}`,
    }, req);
    if (!perm.allowed) {
      return NextResponse.json({ error: perm.error }, { status: perm.status });
    }
  }

  try {
    for (const subdomain of subdomains) {
      const rawZoneId = zoneByDomain.get(String(subdomain.domain).toLowerCase());
    const zoneId = typeof rawZoneId === "string" ? rawZoneId.trim() : "";
    if (!zoneId) {
      return NextResponse.json(
        {
          error: `Cloudflare zone_id is not configured for domain "${subdomain.domain}". Subdomain deletion refused.`,
        },
        { status: 422 },
      );
    }
      if (subdomain.cloudflare_id) {
        try {
          await deleteDnsRecord(subdomain.cloudflare_id, zoneId);
        } catch { }
      }

      for (const record of subdomain.dns_records || []) {
        if (record.cloudflare_id) {
          try {
            await deleteDnsRecord(record.cloudflare_id, zoneId);
          } catch { }
        }
      }
    }

    const subIds = subdomains.map((s) => s.id);
    await cleanupDomainVerificationsForSubdomains({
      subdomainIds: subIds,
      mode: "delete",
      deleteDnsRecord,
    });
    const dbDel = await deleteSubdomainRows(subIds);
    if (!dbDel.ok) {
      return NextResponse.json({ error: dbDel.error }, { status: 500 });
    }

    await logActivity({
      userId,
      event: "SUBDOMAIN_BULK_DELETED",
      metadata: { ids, count: ids.length },
      ip: req.headers.get("x-forwarded-for") ?? undefined,
      userAgent: req.headers.get("user-agent") ?? undefined,
    });

    return NextResponse.json({ success: true, deleted: ids.length });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to delete subdomains";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
