import { NextRequest, NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";
import { authorizeTokenScope, resolveAuthContext } from "@/lib/get-user-id";
import { deleteDnsRecord } from "@/lib/cloudflare";
import {
  classifyRecordLeaseStatus,
  type LeaseAwareDnsRecord,
} from "@/lib/stale-records";
import { computeLeaseUpdateFields } from "@/lib/dns-ownership";

export async function GET(req: NextRequest) {
  const auth = await resolveAuthContext(req);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const scope = await authorizeTokenScope(
    auth.context,
    { resource: "dns", operation: "READ", collectionList: true },
    req,
  );
  if (!scope.allowed) {
    return NextResponse.json({ error: scope.error }, { status: scope.status });
  }

  const { data: rows, error } = await supabase
    .from("dns_records")
    .select("*, subdomains!inner(id, user_id, name, domain, full_domain)")
    .eq("subdomains.user_id", auth.context.userId)
    .order("created_at", { ascending: false });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const now = new Date();
  const records = ((rows as Array<LeaseAwareDnsRecord & {
    subdomains?: { id: string; name: string; domain: string; full_domain: string };
  }>) || []).map((r) => {
    const sub = r.subdomains;
    const fqdn =
      sub && (r.name === sub.name || r.name === sub.full_domain)
        ? sub.full_domain
        : sub
          ? `${r.name}.${sub.domain}`
          : r.name;
    const leaseStatus = classifyRecordLeaseStatus(r, now);
    return {
      id: r.id,
      subdomainId: r.subdomain_id,
      fqdn,
      type: r.type,
      content: r.content,
      managedBySubdns: r.managed_by_subdns !== false,
      adoptedAt: r.adopted_at ?? null,
      lastSeenAt: r.last_seen_at ?? r.created_at ?? null,
      leaseExpiresAt: r.lease_expires_at ?? null,
      staleWarnDays: r.stale_warn_days ?? null,
      autoDeleteStale: Boolean(r.auto_delete_stale),
      leaseStatus,
      status: r.status,
    };
  });

  return NextResponse.json({ records });
}

export async function POST(req: NextRequest) {
  const auth = await resolveAuthContext(req);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const body = await req.json().catch(() => ({}));
  const action = body.action as "heartbeat" | "delete" | undefined;
  const recordIds: string[] = Array.isArray(body.recordIds) ? body.recordIds : [];

  if (!action || !["heartbeat", "delete"].includes(action) || recordIds.length === 0) {
    return NextResponse.json(
      { error: "action ('heartbeat' | 'delete') and recordIds[] are required" },
      { status: 400 },
    );
  }

  const { data: rows } = await supabase
    .from("dns_records")
    .select("*, subdomains!inner(id, user_id, name, domain, full_domain, cloudflare_id)")
    .in("id", recordIds)
    .eq("subdomains.user_id", auth.context.userId);

  const matched = rows || [];
  if (matched.length === 0) {
    return NextResponse.json({ error: "No matching DNS records found" }, { status: 404 });
  }

  const { data: rootDomains } = await supabase.from("root_domains").select("domain, zone_id");
  const zoneByDomain = new Map<string, string | undefined>(
    (rootDomains || []).map((r) => [String(r.domain).toLowerCase(), r.zone_id || undefined]),
  );

  for (const row of matched) {
    const sub = row.subdomains as { domain: string; name: string; full_domain: string };
    const fqdn = row.name === sub.name ? sub.full_domain : `${row.name}.${sub.domain}`;
    const perm = await authorizeTokenScope(
      auth.context,
      {
        resource: "dns",
        operation: action === "delete" ? "DELETE" : "UPDATE",
        zoneId: zoneByDomain.get(String(sub.domain).toLowerCase()) ?? null,
        domain: sub.domain,
        hostname: fqdn,
        recordType: String(row.type).toUpperCase(),
      },
      req,
    );
    if (!perm.allowed) {
      return NextResponse.json({ error: perm.error }, { status: perm.status });
    }
  }

  if (action === "heartbeat") {
    const updates = computeLeaseUpdateFields({
      leaseHours: typeof body.leaseHours === "number" ? body.leaseHours : undefined,
      leaseDays: typeof body.leaseDays === "number" ? body.leaseDays : undefined,
      staleWarnDays: typeof body.staleWarnDays === "number" ? body.staleWarnDays : undefined,
      autoDeleteStale:
        typeof body.autoDeleteStale === "boolean" ? body.autoDeleteStale : undefined,
    });
    await supabase
      .from("dns_records")
      .update(updates)
      .in("id", matched.map((m) => m.id));
    return NextResponse.json({ ok: true, updated: matched.length });
  }

  if (action === "delete") {
    for (const row of matched) {
      const sub = row.subdomains as { domain: string };
      const rawZone = zoneByDomain.get(String(sub.domain).toLowerCase());
      const zoneId = typeof rawZone === "string" ? rawZone.trim() : "";
      if (!zoneId) {
        return NextResponse.json(
          {
            error: `Cloudflare zone_id is not configured for domain "${sub.domain}". DNS deletion refused.`,
          },
          { status: 422 },
        );
      }
    }
  }

  let deleted = 0;
  for (const row of matched) {
    const sub = row.subdomains as { id: string; domain: string; cloudflare_id?: string | null };
    const zoneId = zoneByDomain.get(String(sub.domain).toLowerCase());
    if (row.cloudflare_id && row.managed_by_subdns !== false) {
      try {
        await deleteDnsRecord(row.cloudflare_id, zoneId);
      } catch {
        // Already removed from Cloudflare
      }
    }
    await supabase.from("dns_records").delete().eq("id", row.id);
    if (sub.cloudflare_id && sub.cloudflare_id === row.cloudflare_id) {
      await supabase.from("subdomains").update({ cloudflare_id: "" }).eq("id", sub.id);
    }
    deleted += 1;
  }

  return NextResponse.json({ ok: true, deleted });
}
