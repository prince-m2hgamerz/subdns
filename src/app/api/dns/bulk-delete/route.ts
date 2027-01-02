import { NextRequest, NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";
import { deleteDnsRecord } from "@/lib/cloudflare";
import { logActivity } from "@/lib/activity";
import { authorizeTokenScope, resolveAuthContext } from "@/lib/get-user-id";
import { resolveOwnedSubdomainTarget } from "@/lib/dns-validation";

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

  const { data: records } = await supabase
    .from("dns_records")
    .select("*, subdomains!inner(user_id, name, domain, status)")
    .in("id", ids)
    .eq("subdomains.user_id", userId);

  if (!records || records.length === 0) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const foundIds = new Set(records.map((r) => r.id));
  const missing = ids.filter((id) => !foundIds.has(id));
  if (missing.length > 0) {
    return NextResponse.json({ error: "Some records not found", missing }, { status: 404 });
  }

  const { data: rootDomains } = await supabase.from("root_domains").select("domain, zone_id");
  const zoneByDomain = new Map(
    (rootDomains ?? []).map((r) => [String(r.domain).toLowerCase(), r.zone_id as string | undefined]),
  );

  for (const record of records) {
    const subInfo = Array.isArray(record.subdomains)
      ? (record.subdomains[0] as { name: string; domain: string; status?: string } | undefined)
      : (record.subdomains as { name: string; domain: string; status?: string } | undefined);
    if (subInfo?.status === "SUSPENDED") {
      return NextResponse.json(
        { error: "Cannot delete DNS records belonging to a suspended subdomain." },
        { status: 403 },
      );
    }
    const domainName = subInfo?.domain || "";
    const rawZoneId = domainName ? zoneByDomain.get(domainName.toLowerCase()) : undefined;
    const zoneId = typeof rawZoneId === "string" ? rawZoneId.trim() : "";
    if (!zoneId) {
      return NextResponse.json(
        {
          error: `Cloudflare zone_id is not configured for domain "${domainName || "unknown"}". DNS deletion refused.`,
        },
        { status: 422 },
      );
    }
    const hostRes = subInfo ? resolveOwnedSubdomainTarget(record.name, subInfo.name, subInfo.domain) : null;
    const fqdn = hostRes?.ok ? hostRes.fqdn : (subInfo ? `${subInfo.name}.${subInfo.domain}` : String(record.name));

    const perm = await authorizeTokenScope(auth.context, {
      resource: "dns",
      operation: "DELETE",
      zoneId: zoneId ?? null,
      domain: domainName || null,
      hostname: fqdn,
      recordType: String(record.type).toUpperCase(),
    }, req);
    if (!perm.allowed) {
      return NextResponse.json({ error: perm.error }, { status: perm.status });
    }
  }

  try {
    for (const record of records) {
      if (record.cloudflare_id) {
        const subInfo = Array.isArray(record.subdomains)
          ? (record.subdomains[0] as { domain?: string } | undefined)
          : (record.subdomains as { domain?: string } | undefined);
        const zoneId = subInfo?.domain ? zoneByDomain.get(subInfo.domain.toLowerCase()) : undefined;
        try {
          await deleteDnsRecord(record.cloudflare_id, zoneId);
        } catch { }
      }
    }

    await supabase.from("dns_records").delete().in("id", ids);

    await logActivity({
      userId,
      event: "DNS_BULK_DELETED",
      metadata: { ids, count: ids.length },
      ip: req.headers.get("x-forwarded-for") ?? undefined,
      userAgent: req.headers.get("user-agent") ?? undefined,
    });

    return NextResponse.json({ success: true, deleted: ids.length });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to delete DNS records";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
