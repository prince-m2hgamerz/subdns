import { NextRequest, NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";
import { updateDnsRecord, deleteDnsRecord } from "@/lib/cloudflare";
import { logActivity } from "@/lib/activity";
import { authorizeTokenScope, resolveAuthContext } from "@/lib/get-user-id";
import { resolveOwnedSubdomainTarget } from "@/lib/dns-validation";
import { buildDnsDryRunDiff, computeLeaseUpdateFields } from "@/lib/dns-ownership";
import { inspectDnsTargetSafety } from "@/lib/abuse-detection";
import { camelCaseKeys } from "@/lib/transform";
import { notify } from "@/lib/notifications";

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await resolveAuthContext(req);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  const userId = auth.context.userId;

  const { id } = await params;
  const urlObj = new URL(req.url);
  const body = await req.json();
  const {
    content,
    ttl,
    priority,
    proxied,
    dryRun: bodyDryRun,
    leaseHours,
    leaseDays,
    staleWarnDays,
    autoDeleteStale,
    clearLease,
  } = body;
  const dryRun = bodyDryRun === true || urlObj.searchParams.get("dryRun") === "true";

  const { data: record } = await supabase
    .from("dns_records")
    .select("*, subdomains!inner(user_id, name, domain, status)")
    .eq("id", id)
    .eq("subdomains.user_id", userId)
    .single();

  if (!record) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const subInfo = Array.isArray(record.subdomains)
    ? (record.subdomains[0] as { name: string; domain: string; status?: string } | undefined)
    : (record.subdomains as { name: string; domain: string; status?: string } | undefined);

  if (subInfo?.status === "SUSPENDED") {
    return NextResponse.json(
      { error: "This subdomain is suspended. DNS updates are disabled until restored by an administrator." },
      { status: 403 },
    );
  }

  const { data: rootDomain } = subInfo?.domain
    ? await supabase.from("root_domains").select("zone_id").eq("domain", subInfo.domain).maybeSingle()
    : { data: null };
  const zoneId = rootDomain?.zone_id || undefined;

  const resolvedHost = subInfo
    ? resolveOwnedSubdomainTarget(record.name, subInfo.name, subInfo.domain)
    : null;
  const fqdn = resolvedHost?.ok
    ? resolvedHost.fqdn
    : subInfo
      ? `${subInfo.name}.${subInfo.domain}`
      : String(record.name);

  const perm = await authorizeTokenScope(auth.context, {
    resource: "dns",
    operation: "UPDATE",
    zoneId: zoneId ?? null,
    domain: subInfo?.domain ?? null,
    hostname: fqdn,
    recordType: String(record.type).toUpperCase(),
  }, req);
  if (!perm.allowed) {
    return NextResponse.json({ error: perm.error }, { status: perm.status });
  }

  const nextContent = content ?? record.content;
  const targetSafety = inspectDnsTargetSafety({
    type: String(record.type).toUpperCase(),
    name: String(record.name),
    content: String(nextContent),
    targetDomain: subInfo?.domain,
  });
  if (!targetSafety.allowed) {
    return NextResponse.json(
      { error: targetSafety.reason || "DNS record target blocked by security moderation." },
      { status: 403 },
    );
  }

  const leaseUpdates = computeLeaseUpdateFields({
    leaseHours,
    leaseDays,
    staleWarnDays,
    autoDeleteStale,
    clearLease,
  });

  if (dryRun) {
    const unchanged =
      nextContent === record.content &&
      (ttl === undefined || ttl === record.ttl) &&
      (proxied === undefined || proxied === record.proxied);
    return NextResponse.json(
      buildDnsDryRunDiff({
        action: unchanged ? "unchanged" : "update",
        ownershipStatus: record.managed_by_subdns === false ? "unmanaged" : "owned",
        fqdn,
        type: String(record.type).toUpperCase(),
        before: {
          cloudflareId: record.cloudflare_id,
          content: record.content,
          ttl: record.ttl,
          proxied: record.proxied,
        },
        after: {
          content: String(nextContent),
          ttl: ttl ?? record.ttl,
          proxied: proxied ?? record.proxied,
          leaseExpiresAt:
            (leaseUpdates.lease_expires_at as string | undefined) ??
            record.lease_expires_at ??
            null,
        },
        warnings: targetSafety.signals.map((s) => s.detail),
      }),
    );
  }

  try {
    if (record.cloudflare_id && (content !== undefined || ttl !== undefined || priority !== undefined || proxied !== undefined)) {
      await updateDnsRecord(record.cloudflare_id, {
        type: record.type,
        name: record.name,
        content: nextContent,
        proxied: proxied ?? record.proxied,
        ttl: ttl ?? record.ttl ?? 1,
        ...(priority !== undefined ? { priority } : {}),
      }, zoneId);
    }

    const coreUpdates = {
      ...(content !== undefined && { content }),
      ...(ttl !== undefined && { ttl }),
      ...(priority !== undefined && { priority }),
      ...(proxied !== undefined && { proxied }),
    };

    const firstUpdate = await supabase
      .from("dns_records")
      .update({ ...coreUpdates, ...leaseUpdates })
      .eq("id", id)
      .select("*")
      .single();
    let updated = firstUpdate.data;

    if (firstUpdate.error) {
      const fallback = await supabase
        .from("dns_records")
        .update(coreUpdates)
        .eq("id", id)
        .select("*")
        .single();
      updated = fallback.data;
    }

    await logActivity({
      userId,
      event: "DNS_UPDATED",
      metadata: { id, content, ttl, priority, proxied },
      ip: req.headers.get("x-forwarded-for") ?? undefined,
      userAgent: req.headers.get("user-agent") ?? undefined,
    });

    const subdomainName = subInfo ? `${subInfo.name}.${subInfo.domain}` : String(record.name);

    try {
      await notify(userId, "dns_updated", {
        subdomainId: record.subdomain_id,
        subdomainName,
        recordType: record.type,
        recordName: record.name,
        recordContent: content ?? record.content,
      });
    } catch {}

    return NextResponse.json({ record: camelCaseKeys(updated) });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to update DNS record";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await resolveAuthContext(req);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  const userId = auth.context.userId;

  const { id } = await params;

  const { data: record } = await supabase
    .from("dns_records")
    .select("*, subdomains!inner(user_id, name, domain, status)")
    .eq("id", id)
    .eq("subdomains.user_id", userId)
    .single();

  if (!record) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const subInfo = Array.isArray(record.subdomains)
    ? (record.subdomains[0] as { name: string; domain: string; status?: string } | undefined)
    : (record.subdomains as { name: string; domain: string; status?: string } | undefined);

  if (subInfo?.status === "SUSPENDED") {
    return NextResponse.json(
      { error: "This subdomain is suspended. DNS deletions are disabled until restored by an administrator." },
      { status: 403 },
    );
  }

  const { data: rootDomain } = subInfo?.domain
    ? await supabase.from("root_domains").select("zone_id").eq("domain", subInfo.domain).maybeSingle()
    : { data: null };
  const zoneId = rootDomain?.zone_id || undefined;

  const resolvedHost = subInfo
    ? resolveOwnedSubdomainTarget(record.name, subInfo.name, subInfo.domain)
    : null;
  const fqdn = resolvedHost?.ok
    ? resolvedHost.fqdn
    : subInfo
      ? `${subInfo.name}.${subInfo.domain}`
      : String(record.name);

  const perm = await authorizeTokenScope(auth.context, {
    resource: "dns",
    operation: "DELETE",
    zoneId: zoneId ?? null,
    domain: subInfo?.domain ?? null,
    hostname: fqdn,
    recordType: String(record.type).toUpperCase(),
  }, req);
  if (!perm.allowed) {
    return NextResponse.json({ error: perm.error }, { status: perm.status });
  }

  try {
    if (record.cloudflare_id) {
      await deleteDnsRecord(record.cloudflare_id, zoneId);
    }

    await supabase.from("dns_records").delete().eq("id", id);
    const subdomainName = subInfo ? `${subInfo.name}.${subInfo.domain}` : String(record.name);

    await logActivity({
      userId,
      event: "DNS_DELETED",
      metadata: { id, type: record.type, name: record.name },
      ip: req.headers.get("x-forwarded-for") ?? undefined,
      userAgent: req.headers.get("user-agent") ?? undefined,
    });

    try {
      await notify(userId, "dns_deleted", {
        subdomainId: record.subdomain_id,
        subdomainName,
        recordType: record.type,
        recordName: record.name,
        recordContent: record.content,
      });
    } catch {}

    return NextResponse.json({ success: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to delete DNS record";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
