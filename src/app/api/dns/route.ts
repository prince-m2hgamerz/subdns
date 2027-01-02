import { NextRequest, NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";
import { createDnsRecord, detectDuplicateRecords, validateDnsRecord } from "@/lib/cloudflare";
import { logActivity } from "@/lib/activity";
import { authorizeTokenScope, resolveAuthContext } from "@/lib/get-user-id";
import { resolveOwnedSubdomainTarget } from "@/lib/dns-validation";
import { camelCaseKeys } from "@/lib/transform";
import { getEffectiveUserPlan } from "@/lib/subscription";
import { planLimitResponse } from "@/lib/limit-errors";
import { notify } from "@/lib/notifications";

export async function POST(req: NextRequest) {
  const auth = await resolveAuthContext(req);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  const userId = auth.context.userId;

  const { subdomainId, type, name, content, ttl = 1, priority, proxied = false } = await req.json();

  if (!subdomainId || !type || !content) {
    return NextResponse.json(
      { error: "subdomainId, type, and content are required" },
      { status: 400 }
    );
  }

  const normalizedType = String(type).trim().toUpperCase();
  const validation = await validateDnsRecord(normalizedType, content);
  if (!validation.valid) {
    return NextResponse.json(
      { error: validation.error || `Invalid ${normalizedType} record value` },
      { status: 400 }
    );
  }

  const { data: subdomain } = await supabase
    .from("subdomains")
    .select("id, name, domain, cloudflare_id, user_id")
    .eq("id", subdomainId)
    .eq("user_id", userId)
    .single();

  if (!subdomain) {
    return NextResponse.json({ error: "Subdomain not found" }, { status: 404 });
  }

  // Strict hostname boundary validation (blocks sibling subdomain, prefix lookalike, and root-zone hijacks)
  const hostResolution = resolveOwnedSubdomainTarget(name, subdomain.name, subdomain.domain);
  if (!hostResolution.ok) {
    return NextResponse.json({ error: hostResolution.error }, { status: hostResolution.status });
  }

  const [{ data: rootDomain }, effective, { count: recordCount }] = await Promise.all([
    supabase
      .from("root_domains")
      .select("zone_id")
      .eq("domain", subdomain.domain)
      .maybeSingle(),
    getEffectiveUserPlan(userId),
    supabase
      .from("dns_records")
      .select("*, subdomains!inner(user_id)", { count: "exact", head: true })
      .eq("subdomains.user_id", userId),
  ]);
  const plan = effective.plan;
  const zoneId = rootDomain?.zone_id || undefined;

  const perm = await authorizeTokenScope(auth.context, {
    resource: "dns",
    operation: "CREATE",
    zoneId: zoneId ?? null,
    domain: subdomain.domain,
    hostname: hostResolution.fqdn,
    recordType: normalizedType,
  }, req);
  if (!perm.allowed) {
    return NextResponse.json({ error: perm.error }, { status: perm.status });
  }

  if ((recordCount ?? 0) >= plan.maxDnsRecords) {
    return planLimitResponse({
      resource: "DNS Records",
      item: "dns_record",
      service: "DNS Management",
      current: recordCount ?? plan.maxDnsRecords,
      limit: plan.maxDnsRecords,
      planName: plan.name,
    });
  }

  const isDuplicate = await detectDuplicateRecords(
    normalizedType,
    hostResolution.relativeName,
    content,
    zoneId,
  );

  if (isDuplicate) {
    return NextResponse.json({ error: "This DNS record already exists" }, { status: 409 });
  }

  try {
    const cfRecord = await createDnsRecord({
      type: normalizedType,
      name: hostResolution.relativeName,
      content,
      proxied,
      ttl,
      ...(priority !== undefined ? { priority } : {}),
    }, zoneId);

    const { data: record } = await supabase
      .from("dns_records")
      .insert({
        type: normalizedType,
        name: hostResolution.relativeName,
        content,
        ttl,
        priority,
        proxied,
        status: "ACTIVE",
        cloudflare_id: cfRecord.result?.id ?? "",
        subdomain_id: subdomainId,
      })
      .select("*")
      .single();

    await logActivity({
      userId,
      event: "DNS_CREATED",
      metadata: { subdomainId, type: normalizedType, name: hostResolution.relativeName, fqdn: hostResolution.fqdn, content },
      ip: req.headers.get("x-forwarded-for") ?? undefined,
      userAgent: req.headers.get("user-agent") ?? undefined,
    });

    try {
      await notify(userId, "dns_created", {
        subdomainId,
        subdomainName: `${subdomain.name}.${subdomain.domain}`,
        name: subdomain.name,
        domain: subdomain.domain,
        recordType: normalizedType,
        recordName: hostResolution.relativeName,
        recordContent: content,
      });
    } catch {}

    return NextResponse.json({ record: camelCaseKeys(record) }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to create DNS record";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
