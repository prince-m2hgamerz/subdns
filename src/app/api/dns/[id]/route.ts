import { NextRequest, NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";
import { updateDnsRecord, deleteDnsRecord } from "@/lib/cloudflare";
import { logActivity } from "@/lib/activity";
import { authorizeTokenScope, resolveAuthContext } from "@/lib/get-user-id";
import { resolveOwnedSubdomainTarget } from "@/lib/dns-validation";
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
  const { content, ttl, priority, proxied } = await req.json();

  const { data: record } = await supabase
    .from("dns_records")
    .select("*, subdomains!inner(user_id, name, domain)")
    .eq("id", id)
    .eq("subdomains.user_id", userId)
    .single();

  if (!record) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const subInfo = Array.isArray(record.subdomains)
    ? (record.subdomains[0] as { name: string; domain: string } | undefined)
    : (record.subdomains as { name: string; domain: string } | undefined);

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

  try {
    if (record.cloudflare_id) {
      await updateDnsRecord(record.cloudflare_id, {
        type: record.type,
        name: record.name,
        content: content ?? record.content,
        proxied: proxied ?? record.proxied,
        ttl: ttl ?? record.ttl ?? 1,
        ...(priority !== undefined ? { priority } : {}),
      }, zoneId);
    }

    const { data: updated } = await supabase
      .from("dns_records")
      .update({
        ...(content !== undefined && { content }),
        ...(ttl !== undefined && { ttl }),
        ...(priority !== undefined && { priority }),
        ...(proxied !== undefined && { proxied }),
      })
      .eq("id", id)
      .select("*")
      .single();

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
    .select("*, subdomains!inner(user_id, name, domain)")
    .eq("id", id)
    .eq("subdomains.user_id", userId)
    .single();

  if (!record) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const subInfo = Array.isArray(record.subdomains)
    ? (record.subdomains[0] as { name: string; domain: string } | undefined)
    : (record.subdomains as { name: string; domain: string } | undefined);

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
