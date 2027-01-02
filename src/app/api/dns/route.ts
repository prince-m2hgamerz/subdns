import { NextRequest, NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";
import * as cloudflare from "@/lib/cloudflare";
import { logActivity } from "@/lib/activity";
import { authorizeTokenScope, resolveAuthContext } from "@/lib/get-user-id";
import {
  PUBLIC_RECORD_TYPES,
  isProxiableRecordType,
  isPublicRecordType,
  normalizeDnsName,
  resolveOwnedSubdomainTarget,
  validateDnsComment,
} from "@/lib/dns-validation";
import {
  buildDnsDryRunDiff,
  classifyCloudflareRecordOwnership,
  computeLeaseUpdateFields,
} from "@/lib/dns-ownership";
import {
  buildCnameConflictResponsePayload,
  findCnameConflicts,
} from "@/lib/dns-conflicts";
import { hasUnresolvedAbuseFlags, inspectDnsTargetSafety } from "@/lib/abuse-detection";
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

  const urlObj = new URL(req.url);
  const body = await req.json();
  const {
    subdomainId,
    type,
    name,
    content,
    data,
    comment,
    ttl = 1,
    priority,
    proxied = false,
    dryRun: bodyDryRun,
    adopt: bodyAdopt,
    leaseHours,
    leaseDays,
    staleWarnDays,
    autoDeleteStale,
  } = body;

  const dryRun = bodyDryRun === true || urlObj.searchParams.get("dryRun") === "true";
  const adopt = bodyAdopt === true || urlObj.searchParams.get("adopt") === "true";

  const hasData = Boolean(data && typeof data === "object" && !Array.isArray(data));
  if (!subdomainId || !type || (!content && !hasData)) {
    return NextResponse.json(
      { error: "subdomainId, type, and content (or structured data) are required" },
      { status: 400 }
    );
  }

  const commentCheck = validateDnsComment(comment);
  if (!commentCheck.valid) {
    return NextResponse.json(
      { error: commentCheck.error || "Invalid comment" },
      { status: 400 },
    );
  }
  const normalizedComment = commentCheck.comment;

  const normalizedType = String(type).trim().toUpperCase();
  if (!isPublicRecordType(normalizedType)) {
    return NextResponse.json(
      {
        error: `DNS record type "${normalizedType}" is not enabled. Allowed types: ${PUBLIC_RECORD_TYPES.join(", ")}`,
      },
      { status: 400 },
    );
  }
  const parsedPriority =
    priority !== undefined && priority !== null && priority !== ""
      ? Number(priority)
      : undefined;
  if (parsedPriority !== undefined && (!Number.isInteger(parsedPriority) || parsedPriority < 0 || parsedPriority > 65535)) {
    return NextResponse.json(
      { error: "Priority must be an integer between 0 and 65535" },
      { status: 400 },
    );
  }
  const effectiveProxied = isProxiableRecordType(normalizedType)
    ? Boolean(proxied)
    : false;
  const effectiveTtl = effectiveProxied ? 1 : (Number(ttl) || 1);

  const validation = await cloudflare.validateDnsRecord(normalizedType, String(content ?? ""), {
    priority: parsedPriority ?? null,
    data: hasData ? (data as Record<string, unknown>) : null,
    name: typeof name === "string" ? name : null,
  });
  if (!validation.valid) {
    return NextResponse.json(
      { error: validation.error || `Invalid ${normalizedType} record value` },
      { status: 400 }
    );
  }
  const resolvedContent = validation.normalizedContent ?? String(content ?? "");
  const resolvedData = validation.cfData ?? (hasData ? (data as Record<string, unknown>) : undefined);
  const resolvedPriority =
    parsedPriority !== undefined ? parsedPriority : validation.priority;

  const { data: subdomain } = await supabase
    .from("subdomains")
    .select("id, name, domain, status, cloudflare_id, user_id")
    .eq("id", subdomainId)
    .eq("user_id", userId)
    .single();

  if (!subdomain) {
    return NextResponse.json({ error: "Subdomain not found" }, { status: 404 });
  }

  if (subdomain.status === "SUSPENDED") {
    return NextResponse.json(
      { error: "This subdomain is suspended. DNS modifications are disabled until restored by an administrator." },
      { status: 403 },
    );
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
  const zoneId =
    typeof rootDomain?.zone_id === "string" && rootDomain.zone_id.trim()
      ? rootDomain.zone_id.trim()
      : "";

  if (!zoneId) {
    return NextResponse.json(
      {
        error: `Cloudflare zone_id is not configured for domain "${subdomain.domain}". DNS operations are disabled until configured.`,
      },
      { status: 422 },
    );
  }

  if (
    normalizedType === "NS" &&
    hostResolution.relativeName === normalizeDnsName(subdomain.name)
  ) {
    return NextResponse.json(
      { error: "NS records on the subdomain apex are managed via Delegated mode. Enter a child name instead." },
      { status: 400 },
    );
  }

  const perm = await authorizeTokenScope(auth.context, {
    resource: "dns",
    operation: "CREATE",
    zoneId,
    domain: subdomain.domain,
    hostname: hostResolution.fqdn,
    recordType: normalizedType,
  }, req);
  if (!perm.allowed) {
    return NextResponse.json({ error: perm.error }, { status: perm.status });
  }

  // Malware, internal/metadata IP, and phishing forwarder moderation check before Cloudflare
  const targetSafety = inspectDnsTargetSafety({
    type: normalizedType,
    name: hostResolution.relativeName,
    content: resolvedContent,
    data: resolvedData ?? null,
    targetDomain: subdomain.domain,
  });
  if (!targetSafety.allowed) {
    try {
      await supabase.from("abuse_flags").insert({
        subdomain_name: subdomain.name,
        target_domain: subdomain.domain,
        user_id: userId,
        score: targetSafety.score,
        signals: targetSafety.signals,
        verdict: "block",
        review_status: "pending",
      });
      await logActivity({
        userId,
        subdomainId,
        event: "SECURITY_EVENT",
        description: `Blocked unsafe DNS record on ${hostResolution.fqdn}: ${targetSafety.reason}`,
        metadata: { fqdn: hostResolution.fqdn, type: normalizedType, content, signals: targetSafety.signals },
      });
    } catch {}
    return NextResponse.json(
      { error: targetSafety.reason || "DNS record target blocked by security moderation." },
      { status: 403 },
    );
  }

  if (proxied && (await hasUnresolvedAbuseFlags(userId))) {
    return NextResponse.json(
      {
        error:
          "Cloudflare orange-cloud proxy is disabled while your account has pending or rejected abuse flags.",
      },
      { status: 403 },
    );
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

  // Ownership & CNAME conflict check: inspect tracked DB records + live Cloudflare records at this FQDN
  const [{ data: trackedRows }, cfExistingRes] = await Promise.all([
    supabase
      .from("dns_records")
      .select("id, type, name, content, cloudflare_id, managed_by_subdns")
      .eq("subdomain_id", subdomainId),
    cloudflare.listDnsRecords({ name: hostResolution.fqdn }, zoneId).catch(() => ({
      result: [],
    })),
  ]);

  const allCfForHost = (cfExistingRes.result || []).filter(
    (r) =>
      r.name.toLowerCase() === hostResolution.fqdn.toLowerCase() ||
      r.name.toLowerCase() === hostResolution.relativeName.toLowerCase(),
  );

  const isMultiValueAcmeTxt =
    normalizedType === "TXT" &&
    (hostResolution.relativeName === "_acme-challenge" ||
      hostResolution.relativeName.startsWith("_acme-challenge."));

  const matchingCfList = allCfForHost.filter(
    (r) => String(r.type || "").toUpperCase() === normalizedType,
  );

  const cnameConflicts = findCnameConflicts({
    proposedType: normalizedType,
    targetName: hostResolution.relativeName,
    subdomainName: subdomain.name,
    rootDomain: subdomain.domain,
    records: [
      ...(trackedRows || []),
      ...allCfForHost.map((r) => ({
        type: r.type,
        name: r.name,
        content: r.content,
        cloudflare_id: r.id,
        managed_by_subdns: false,
      })),
    ],
  });

  if (
    cnameConflicts.length > 0 &&
    !(adopt && matchingCfList.length > 0 && cnameConflicts.length === 1 && cnameConflicts[0].type === normalizedType)
  ) {
    return NextResponse.json(
      buildCnameConflictResponsePayload({
        proposedType: normalizedType,
        fqdn: hostResolution.fqdn,
        subdomainName: subdomain.name,
        rootDomain: subdomain.domain,
        conflicts: cnameConflicts,
      }),
      { status: 409 },
    );
  }
  // For _acme-challenge TXT (e.g. apex + wildcard certs sharing _acme-challenge.<host>),
  // only match an existing Cloudflare record when its value also matches so distinct tokens coexist.
  const matchingCf = isMultiValueAcmeTxt
    ? matchingCfList.find((r) => r.content === resolvedContent)
    : matchingCfList[0];

  const ownershipStatus = classifyCloudflareRecordOwnership({
    cfRecordId: matchingCf?.id,
    subdomainCloudflareId: subdomain.cloudflare_id,
    trackedRows: trackedRows || [],
  });

  const leaseFields = computeLeaseUpdateFields({
    leaseHours,
    leaseDays,
    staleWarnDays,
    autoDeleteStale,
  });

  if (matchingCf && ownershipStatus === "unmanaged") {
    if (dryRun) {
      return NextResponse.json(
        buildDnsDryRunDiff({
          action: adopt ? "adopt_and_update" : "blocked_unmanaged",
          ownershipStatus: "unmanaged",
          fqdn: hostResolution.fqdn,
          type: normalizedType,
          before: {
            cloudflareId: matchingCf.id,
            content: matchingCf.content,
            ttl: matchingCf.ttl,
            proxied: matchingCf.proxied,
          },
          after: {
            content: resolvedContent,
            ttl: effectiveTtl,
            proxied: effectiveProxied,
            leaseExpiresAt: (leaseFields.lease_expires_at as string | undefined) ?? null,
          },
          warnings: adopt
            ? [`Will adopt existing unmanaged Cloudflare record (${matchingCf.id}) into SubDNS tracking.`]
            : [
                `Unmanaged Cloudflare ${normalizedType} record (${matchingCf.id}) already exists for ${hostResolution.fqdn}. Pass adopt: true to claim and manage it.`,
              ],
        }),
      );
    }

    if (!adopt) {
      return NextResponse.json(
        {
          error: `An unmanaged ${normalizedType} record already exists in Cloudflare for "${hostResolution.fqdn}". Refusing to overwrite a record SubDNS did not create unless adopt: true is explicitly passed.`,
          code: "UNMANAGED_RECORD_EXISTS",
          ownershipStatus: "unmanaged",
          existingRecordId: matchingCf.id,
        },
        { status: 409 },
      );
    }
  }

  const isDuplicate =
    matchingCfList.some((r) => r.content === resolvedContent) ||
    (!matchingCf
      ? await cloudflare.detectDuplicateRecords(
          normalizedType,
          hostResolution.relativeName,
          resolvedContent,
          zoneId,
        )
      : false);

  if (isDuplicate) {
    return NextResponse.json({ error: "This DNS record already exists" }, { status: 409 });
  }

  if (dryRun) {
    return NextResponse.json(
      buildDnsDryRunDiff({
        action: matchingCf ? "update" : "create",
        ownershipStatus,
        fqdn: hostResolution.fqdn,
        type: normalizedType,
        before: matchingCf
          ? {
              cloudflareId: matchingCf.id,
              content: matchingCf.content,
              ttl: matchingCf.ttl,
              proxied: matchingCf.proxied,
            }
          : null,
        after: {
          content: resolvedContent,
          ttl: effectiveTtl,
          proxied: effectiveProxied,
          leaseExpiresAt: (leaseFields.lease_expires_at as string | undefined) ?? null,
        },
        warnings: targetSafety.signals.map((s) => s.detail),
      }),
    );
  }

  try {
    let cfId = "";
    const cfPayload: Parameters<typeof cloudflare.createDnsRecord>[0] = {
      type: normalizedType,
      name: hostResolution.relativeName,
      ...(resolvedData ? { data: resolvedData } : { content: resolvedContent }),
      proxied: effectiveProxied,
      ttl: effectiveTtl,
      ...(resolvedPriority !== undefined && !resolvedData ? { priority: resolvedPriority } : {}),
      ...(normalizedComment !== undefined && normalizedComment !== null ? { comment: normalizedComment } : {}),
    };

    if (matchingCf && ownershipStatus === "unmanaged" && adopt) {
      await cloudflare.updateDnsRecord(matchingCf.id, cfPayload, zoneId);
      cfId = matchingCf.id;
    } else {
      const cfRecord = await cloudflare.createDnsRecord(cfPayload, zoneId);
      cfId = cfRecord.result?.id ?? "";
    }

    const baseInsert = {
      type: normalizedType,
      name: hostResolution.relativeName,
      content: resolvedContent,
      ttl: effectiveTtl,
      priority: resolvedPriority ?? null,
      proxied: effectiveProxied,
      status: "ACTIVE",
      cloudflare_id: cfId,
      subdomain_id: subdomainId,
    };

    const nowIso = new Date().toISOString();
    const firstInsert = await supabase
      .from("dns_records")
      .insert({
        ...baseInsert,
        ...(normalizedComment !== undefined ? { comment: normalizedComment } : {}),
        ...(resolvedData ? { data: resolvedData } : {}),
        managed_by_subdns: true,
        ...(adopt ? { adopted_at: nowIso } : {}),
        ...leaseFields,
      })
      .select("*")
      .single();
    let record = firstInsert.data;

    if (firstInsert.error) {
      const fallback = await supabase
        .from("dns_records")
        .insert(baseInsert)
        .select("*")
        .single();
      if (fallback.error) {
        return NextResponse.json({ error: fallback.error.message }, { status: 500 });
      }
      record = fallback.data;
    }

    await logActivity({
      userId,
      subdomainId,
      event: adopt && ownershipStatus === "unmanaged" ? "DNS_RECORD_ADOPTED" : "DNS_CREATED",
      metadata: {
        subdomainId,
        type: normalizedType,
        name: hostResolution.relativeName,
        fqdn: hostResolution.fqdn,
        content: resolvedContent,
        adopted: Boolean(adopt && ownershipStatus === "unmanaged"),
      },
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
        recordContent: resolvedContent,
      });
    } catch {}

    return NextResponse.json({ record: camelCaseKeys(record) }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to create DNS record";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
