import { NextRequest, NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";
import * as cloudflare from "@/lib/cloudflare";
import { logActivity } from "@/lib/activity";
import { authorizeTokenScope, resolveAuthContext } from "@/lib/get-user-id";
import {
  PUBLIC_RECORD_TYPES,
  isCloudflareRecordMissingError,
  isProxiableRecordType,
  isPublicRecordType,
  normalizeDnsName,
  resolveOwnedSubdomainTarget,
  validateDnsComment,
  validateDnsRecordInput,
} from "@/lib/dns-validation";
import { buildDnsDryRunDiff, computeLeaseUpdateFields } from "@/lib/dns-ownership";
import {
  buildCnameConflictResponsePayload,
  findCnameConflicts,
} from "@/lib/dns-conflicts";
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
    type: requestedType,
    name: requestedName,
    content,
    data,
    comment,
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
    .select("*, subdomains!inner(user_id, name, domain, status, cloudflare_id)")
    .eq("id", id)
    .eq("subdomains.user_id", userId)
    .single();

  if (!record) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const recordType = String(record.type).toUpperCase();
  if (
    requestedType !== undefined &&
    String(requestedType).trim().toUpperCase() !== recordType
  ) {
    return NextResponse.json(
      { error: "DNS record type cannot be changed when editing; delete and recreate the record instead." },
      { status: 400 },
    );
  }
  if (!isPublicRecordType(recordType)) {
    return NextResponse.json(
      {
        error: `DNS record type "${recordType}" is not enabled. Allowed types: ${PUBLIC_RECORD_TYPES.join(", ")}`,
      },
      { status: 400 },
    );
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
  const zoneId =
    typeof rootDomain?.zone_id === "string" && rootDomain.zone_id.trim()
      ? rootDomain.zone_id.trim()
      : "";
  if (!zoneId) {
    return NextResponse.json(
      {
        error: `Cloudflare zone_id is not configured for domain "${subInfo?.domain || "unknown"}". DNS operations are disabled until configured.`,
      },
      { status: 422 },
    );
  }

  let nextName = String(record.name);
  let fqdn = subInfo ? `${subInfo.name}.${subInfo.domain}` : String(record.name);

  if (requestedName !== undefined && subInfo) {
    const nextHost = resolveOwnedSubdomainTarget(requestedName, subInfo.name, subInfo.domain);
    if (!nextHost.ok) {
      return NextResponse.json({ error: nextHost.error }, { status: nextHost.status });
    }
    if (
      recordType === "NS" &&
      nextHost.relativeName === normalizeDnsName(subInfo.name)
    ) {
      return NextResponse.json(
        { error: "NS records on the subdomain apex are managed via Delegated mode. Enter a child name instead." },
        { status: 400 },
      );
    }
    nextName = nextHost.relativeName;
    fqdn = nextHost.fqdn;
  } else if (subInfo) {
    const resolvedHost = resolveOwnedSubdomainTarget(record.name, subInfo.name, subInfo.domain);
    if (resolvedHost.ok) {
      fqdn = resolvedHost.fqdn;
    }
  }

  const perm = await authorizeTokenScope(auth.context, {
    resource: "dns",
    operation: "UPDATE",
    zoneId: zoneId ?? null,
    domain: subInfo?.domain ?? null,
    hostname: fqdn,
    recordType,
  }, req);
  if (!perm.allowed) {
    return NextResponse.json({ error: perm.error }, { status: perm.status });
  }

  const commentCheck = validateDnsComment(comment);
  if (!commentCheck.valid) {
    return NextResponse.json(
      { error: commentCheck.error || "Invalid comment" },
      { status: 400 },
    );
  }
  const hasComment = comment !== undefined;
  const normalizedComment = commentCheck.comment ?? null;
  const hasData = Boolean(data && typeof data === "object" && !Array.isArray(data));

  const nextContentRaw = content !== undefined ? String(content) : String(record.content);
  const nextPriority =
    priority !== undefined
      ? (priority === null || priority === "" ? null : Number(priority))
      : (record.priority ?? null);
  if (
    nextPriority !== null &&
    (!Number.isInteger(nextPriority) || nextPriority < 0 || nextPriority > 65535)
  ) {
    return NextResponse.json(
      { error: "Priority must be an integer between 0 and 65535" },
      { status: 400 },
    );
  }

  let nextContent = nextContentRaw;
  let nextData: Record<string, unknown> | undefined = hasData
    ? (data as Record<string, unknown>)
    : (record.data && typeof record.data === "object" ? (record.data as Record<string, unknown>) : undefined);

  if (
    content !== undefined ||
    hasData ||
    priority !== undefined ||
    requestedName !== undefined
  ) {
    const validation = validateDnsRecordInput(recordType, nextContentRaw, {
      priority: nextPriority,
      data: hasData ? (data as Record<string, unknown>) : null,
      name: nextName,
    });
    if (!validation.valid) {
      return NextResponse.json(
        { error: validation.error || `Invalid ${recordType} record value` },
        { status: 400 },
      );
    }
    if (validation.normalizedContent !== undefined) {
      nextContent = validation.normalizedContent;
    }
    if (validation.cfData) {
      nextData = validation.cfData;
    }
  }

  const isProxiable = isProxiableRecordType(recordType);
  const effectiveProxied = isProxiable ? Boolean(proxied ?? record.proxied) : false;
  const effectiveTtl = effectiveProxied ? 1 : (Number(ttl ?? record.ttl ?? 1) || 1);

  const targetSafety = inspectDnsTargetSafety({
    type: recordType,
    name: nextName,
    content: nextContent,
    data: nextData ?? null,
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

  if (subInfo) {
    const { data: siblingRecords } = await supabase
      .from("dns_records")
      .select("id, type, name, content, cloudflare_id, managed_by_subdns")
      .eq("subdomain_id", record.subdomain_id);

    const conflicts = findCnameConflicts({
      proposedType: recordType,
      targetName: nextName,
      subdomainName: subInfo.name,
      rootDomain: subInfo.domain,
      records: siblingRecords || [],
      excludeRecordId: id,
      excludeCloudflareId: record.cloudflare_id ? String(record.cloudflare_id) : undefined,
    });
    if (conflicts.length > 0) {
      return NextResponse.json(
        buildCnameConflictResponsePayload({
          proposedType: recordType,
          fqdn,
          subdomainName: subInfo.name,
          rootDomain: subInfo.domain,
          conflicts,
        }),
        { status: 409 },
      );
    }
  }

  if (dryRun) {
    const unchanged =
      nextName === record.name &&
      nextContent === record.content &&
      effectiveTtl === (record.ttl ?? 1) &&
      effectiveProxied === Boolean(record.proxied);
    return NextResponse.json(
      buildDnsDryRunDiff({
        action: unchanged ? "unchanged" : "update",
        ownershipStatus: record.managed_by_subdns === false ? "unmanaged" : "owned",
        fqdn,
        type: recordType,
        before: {
          cloudflareId: record.cloudflare_id,
          content: record.content,
          ttl: record.ttl,
          proxied: record.proxied,
        },
        after: {
          content: nextContent,
          ttl: effectiveTtl,
          proxied: effectiveProxied,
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
    let nextCloudflareId = record.cloudflare_id as string | null;
    const shouldSyncCloudflare =
      content !== undefined ||
      hasData ||
      hasComment ||
      requestedName !== undefined ||
      ttl !== undefined ||
      priority !== undefined ||
      proxied !== undefined;

    if (shouldSyncCloudflare) {
      const cfParams: Parameters<typeof cloudflare.createDnsRecord>[0] = {
        type: recordType,
        name: nextName,
        ...(nextData ? { data: nextData } : { content: nextContent }),
        proxied: effectiveProxied,
        ttl: effectiveTtl,
        ...(nextPriority !== null && !nextData ? { priority: nextPriority } : {}),
        ...(hasComment ? { comment: normalizedComment ?? "" } : {}),
      };

      if (nextCloudflareId) {
        try {
          await cloudflare.updateDnsRecord(nextCloudflareId, cfParams, zoneId);
        } catch (err) {
          if (isCloudflareRecordMissingError(err)) {
            const recreated = await cloudflare.createDnsRecord(cfParams, zoneId);
            nextCloudflareId = recreated.result?.id ?? nextCloudflareId;
          } else {
            throw err;
          }
        }
      } else {
        const created = await cloudflare.createDnsRecord(cfParams, zoneId);
        nextCloudflareId = created.result?.id ?? nextCloudflareId;
      }
    }

    const coreUpdates: Record<string, unknown> = {
      ...(requestedName !== undefined && { name: nextName }),
      ...((content !== undefined || hasData) && { content: nextContent }),
      ...(ttl !== undefined || proxied !== undefined ? { ttl: effectiveTtl } : {}),
      ...(priority !== undefined && { priority: nextPriority }),
      ...(proxied !== undefined && { proxied: effectiveProxied }),
      ...(nextCloudflareId && nextCloudflareId !== record.cloudflare_id ? { cloudflare_id: nextCloudflareId } : {}),
    };

    const extendedUpdates: Record<string, unknown> = {
      ...coreUpdates,
      ...(hasComment ? { comment: normalizedComment } : {}),
      ...(nextData && (hasData || content !== undefined || priority !== undefined) ? { data: nextData } : {}),
    };

    const payloadWithLease = { ...extendedUpdates, ...leaseUpdates };
    let updated = record;
    if (Object.keys(payloadWithLease).length > 0) {
      const firstUpdate = await supabase
        .from("dns_records")
        .update(payloadWithLease)
        .eq("id", id)
        .select("*")
        .single();

      if (firstUpdate.error) {
        if (Object.keys(coreUpdates).length > 0) {
          const fallback = await supabase
            .from("dns_records")
            .update(coreUpdates)
            .eq("id", id)
            .select("*")
            .single();
          if (fallback.error) {
            return NextResponse.json({ error: fallback.error.message }, { status: 500 });
          }
          if (fallback.data) updated = fallback.data;
        }
      } else if (firstUpdate.data) {
        updated = firstUpdate.data;
      }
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
    .select("*, subdomains!inner(user_id, name, domain, status, cloudflare_id)")
    .eq("id", id)
    .eq("subdomains.user_id", userId)
    .single();

  if (!record) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const subInfo = Array.isArray(record.subdomains)
    ? (record.subdomains[0] as { name: string; domain: string; status?: string; cloudflare_id?: string | null } | undefined)
    : (record.subdomains as { name: string; domain: string; status?: string; cloudflare_id?: string | null } | undefined);

  if (subInfo?.status === "SUSPENDED") {
    return NextResponse.json(
      { error: "This subdomain is suspended. DNS deletions are disabled until restored by an administrator." },
      { status: 403 },
    );
  }

  const { data: rootDomain } = subInfo?.domain
    ? await supabase.from("root_domains").select("zone_id").eq("domain", subInfo.domain).maybeSingle()
    : { data: null };
  const zoneId =
    typeof rootDomain?.zone_id === "string" && rootDomain.zone_id.trim()
      ? rootDomain.zone_id.trim()
      : "";
  if (!zoneId) {
    return NextResponse.json(
      {
        error: `Cloudflare zone_id is not configured for domain "${subInfo?.domain || "unknown"}". DNS deletion refused.`,
      },
      { status: 422 },
    );
  }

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
      try {
        await cloudflare.deleteDnsRecord(record.cloudflare_id, zoneId);
      } catch (err) {
        if (!isCloudflareRecordMissingError(err)) throw err;
      }
    }

    const { error: delError } = await supabase.from("dns_records").delete().eq("id", id);
    if (delError) {
      return NextResponse.json({ error: delError.message }, { status: 500 });
    }
    if (record.cloudflare_id && subInfo?.cloudflare_id === record.cloudflare_id) {
      await supabase
        .from("subdomains")
        .update({ cloudflare_id: "" })
        .eq("id", record.subdomain_id);
    }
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
