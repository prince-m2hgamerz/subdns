import { NextRequest, NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";
import * as cloudflare from "@/lib/cloudflare";
import { logActivity } from "@/lib/activity";
import { requireAdmin } from "@/lib/admin-auth-guard";
import {
  PUBLIC_RECORD_TYPES,
  isCloudflareRecordMissingError,
  isProxiableRecordType,
  isPublicRecordType,
  resolveOwnedSubdomainTarget,
  validateDnsComment,
  validateDnsRecordInput,
} from "@/lib/dns-validation";

export async function GET() {
  const auth = await requireAdmin();
  if (!auth.allowed) return auth.response;

  const { data: records, error } = await supabase
    .from("dns_records")
    .select("*, subdomain:subdomains(name, domain, user_id)")
    .order("created_at", { ascending: false });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json(records);
}

export async function POST(req: NextRequest) {
  const auth = await requireAdmin();
  if (!auth.allowed) return auth.response;

  const { subdomainId, type, name, content, data, comment, ttl = 1, priority, proxied = false } = await req.json();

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
  const effectiveProxied = isProxiableRecordType(normalizedType)
    ? Boolean(proxied)
    : false;
  const effectiveTtl = effectiveProxied ? 1 : (Number(ttl) || 1);

  const validation = validateDnsRecordInput(normalizedType, String(content ?? ""), {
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
    .select("id, name, domain, cloudflare_id")
    .eq("id", subdomainId)
    .single();

  if (!subdomain) {
    return NextResponse.json({ error: "Subdomain not found" }, { status: 404 });
  }

  const hostRes = resolveOwnedSubdomainTarget(name, subdomain.name, subdomain.domain);
  if (!hostRes.ok) {
    return NextResponse.json({ error: hostRes.error }, { status: hostRes.status });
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
        error: `Cloudflare zone_id is not configured for domain "${subdomain.domain}". DNS operations are disabled until configured.`,
      },
      { status: 422 },
    );
  }

  const isDuplicate = await cloudflare.detectDuplicateRecords(
    normalizedType,
    hostRes.relativeName,
    resolvedContent,
    zoneId,
  );

  if (isDuplicate) {
    return NextResponse.json({ error: "This DNS record already exists" }, { status: 409 });
  }

  const cfPayload: Parameters<typeof cloudflare.createDnsRecord>[0] = {
    type: normalizedType,
    name: hostRes.relativeName,
    ...(resolvedData ? { data: resolvedData } : { content: resolvedContent }),
    proxied: effectiveProxied,
    ttl: effectiveTtl,
    ...(resolvedPriority !== undefined && !resolvedData ? { priority: resolvedPriority } : {}),
    ...(normalizedComment !== undefined && normalizedComment !== null ? { comment: normalizedComment } : {}),
  };

  try {
    const cfRecord = await cloudflare.createDnsRecord(cfPayload, zoneId);

    const baseInsert: Record<string, unknown> = {
      type: normalizedType,
      name: hostRes.relativeName,
      content: resolvedContent,
      ttl: effectiveTtl,
      proxied: effectiveProxied,
      status: "ACTIVE",
      cloudflare_id: cfRecord.result?.id ?? "",
      subdomain_id: subdomainId,
    };
    if (resolvedPriority !== undefined) baseInsert.priority = resolvedPriority;

    const firstInsert = await supabase
      .from("dns_records")
      .insert({
        ...baseInsert,
        ...(normalizedComment !== undefined ? { comment: normalizedComment } : {}),
        ...(resolvedData ? { data: resolvedData } : {}),
      })
      .select("*")
      .single();

    let record = firstInsert.data;
    let insertError = firstInsert.error;
    if (insertError) {
      const fallback = await supabase
        .from("dns_records")
        .insert(baseInsert)
        .select("*")
        .single();
      record = fallback.data;
      insertError = fallback.error;
    }

    if (insertError) {
      return NextResponse.json({ error: insertError.message }, { status: 500 });
    }

    await logActivity({
      userId: auth.userId,
      event: "ADMIN_DNS_CREATED",
      metadata: { subdomainId, type: normalizedType, name: hostRes.relativeName, content: resolvedContent },
      ip: req.headers.get("x-forwarded-for") ?? undefined,
      userAgent: req.headers.get("user-agent") ?? undefined,
    });

    return NextResponse.json({ record }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to create DNS record";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  const auth = await requireAdmin();
  if (!auth.allowed) return auth.response;

  const { id, type: requestedType, name, content, data, comment, ttl, priority, proxied } = await req.json();
  if (!id) {
    return NextResponse.json({ error: "Record id is required" }, { status: 400 });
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

  const { data: existing } = await supabase
    .from("dns_records")
    .select("*, subdomain:subdomains(name, domain)")
    .eq("id", id)
    .single();

  if (!existing) {
    return NextResponse.json({ error: "DNS record not found" }, { status: 404 });
  }

  const recordType = String(existing.type).toUpperCase();
  if (requestedType !== undefined && String(requestedType).trim().toUpperCase() !== recordType) {
    return NextResponse.json(
      { error: "Record type cannot be changed when editing" },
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

  const subInfo = Array.isArray(existing.subdomain)
    ? (existing.subdomain[0] as { name: string; domain: string } | undefined)
    : (existing.subdomain as { name: string; domain: string } | undefined);

  let nextName = String(existing.name);
  if (name !== undefined && subInfo) {
    const hostRes = resolveOwnedSubdomainTarget(name, subInfo.name, subInfo.domain);
    if (!hostRes.ok) {
      return NextResponse.json({ error: hostRes.error }, { status: hostRes.status });
    }
    nextName = hostRes.relativeName;
  }

  const nextContentRaw = content !== undefined ? String(content) : String(existing.content);
  const nextPriority =
    priority !== undefined
      ? (priority === null || priority === "" ? null : Number(priority))
      : (existing.priority ?? null);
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
  const nextContent = validation.normalizedContent ?? nextContentRaw;
  const nextData =
    validation.cfData ??
    (hasData ? (data as Record<string, unknown>) : (existing.data as Record<string, unknown> | undefined));

  const isProxiable = isProxiableRecordType(recordType);
  const effectiveProxied = isProxiable ? Boolean(proxied ?? existing.proxied) : false;
  const effectiveTtl = effectiveProxied ? 1 : (Number(ttl ?? existing.ttl ?? 1) || 1);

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

  try {
    let cfId = existing.cloudflare_id as string | null;
    const cfParams: Parameters<typeof cloudflare.createDnsRecord>[0] = {
      type: recordType,
      name: nextName,
      ...(nextData ? { data: nextData } : { content: nextContent }),
      proxied: effectiveProxied,
      ttl: effectiveTtl,
      ...(nextPriority !== null && !nextData ? { priority: nextPriority } : {}),
      ...(hasComment ? { comment: normalizedComment ?? "" } : {}),
    };
    if (cfId) {
      try {
        await cloudflare.updateDnsRecord(cfId, cfParams, zoneId);
      } catch (err) {
        if (isCloudflareRecordMissingError(err)) {
          const recreated = await cloudflare.createDnsRecord(cfParams, zoneId);
          cfId = recreated.result?.id ?? cfId;
        } else {
          throw err;
        }
      }
    } else {
      const created = await cloudflare.createDnsRecord(cfParams, zoneId);
      cfId = created.result?.id ?? cfId;
    }

    const coreUpdate = {
      name: nextName,
      content: nextContent,
      ttl: effectiveTtl,
      priority: nextPriority,
      proxied: effectiveProxied,
      ...(cfId && cfId !== existing.cloudflare_id ? { cloudflare_id: cfId } : {}),
    };

    const firstUpd = await supabase
      .from("dns_records")
      .update({
        ...coreUpdate,
        ...(hasComment ? { comment: normalizedComment } : {}),
        ...(nextData ? { data: nextData } : {}),
      })
      .eq("id", id)
      .select("*, subdomain:subdomains(name, domain, user_id)")
      .single();

    let record = firstUpd.data;
    let updateError = firstUpd.error;
    if (updateError) {
      const fallback = await supabase
        .from("dns_records")
        .update(coreUpdate)
        .eq("id", id)
        .select("*, subdomain:subdomains(name, domain, user_id)")
        .single();
      record = fallback.data;
      updateError = fallback.error;
    }

    if (updateError) {
      return NextResponse.json({ error: updateError.message }, { status: 500 });
    }

    await logActivity({
      userId: auth.userId,
      subdomainId: existing.subdomain_id ?? undefined,
      event: "ADMIN_DNS_UPDATED",
      metadata: { recordId: id, type: recordType, name: nextName, content: nextContent },
      ip: req.headers.get("x-forwarded-for") ?? undefined,
      userAgent: req.headers.get("user-agent") ?? undefined,
    });

    return NextResponse.json({ record });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to update DNS record";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  const auth = await requireAdmin();
  if (!auth.allowed) return auth.response;

  const id = new URL(req.url).searchParams.get("id");
  if (!id) {
    return NextResponse.json({ error: "Record id is required" }, { status: 400 });
  }

  try {
    const { data: existing, error: fetchError } = await supabase
      .from("dns_records")
      .select("id, cloudflare_id, subdomain_id, type, name, content, subdomain:subdomains(domain)")
      .eq("id", id)
      .single();

    if (fetchError || !existing) {
      return NextResponse.json({ error: "DNS record not found" }, { status: 404 });
    }

    const subInfo = Array.isArray(existing.subdomain)
      ? (existing.subdomain[0] as { domain?: string } | undefined)
      : (existing.subdomain as { domain?: string } | undefined);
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

    if (existing.cloudflare_id) {
      try {
        await cloudflare.deleteDnsRecord(existing.cloudflare_id, zoneId);
      } catch (err) {
        if (!isCloudflareRecordMissingError(err)) {
          const message = err instanceof Error ? err.message : "Failed to delete Cloudflare record";
          return NextResponse.json({ error: message }, { status: 502 });
        }
      }
    }

    const { error: deleteError } = await supabase
      .from("dns_records")
      .delete()
      .eq("id", id);

    if (deleteError) {
      return NextResponse.json({ error: deleteError.message }, { status: 500 });
    }

    await logActivity({
      userId: auth.userId,
      subdomainId: existing.subdomain_id ?? undefined,
      event: "ADMIN_DNS_DELETED",
      metadata: {
        recordId: existing.id,
        type: existing.type,
        name: existing.name,
        content: existing.content,
      },
      ip: req.headers.get("x-forwarded-for") ?? undefined,
      userAgent: req.headers.get("user-agent") ?? undefined,
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to delete DNS record";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
