import { NextRequest, NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";
import * as cloudflare from "@/lib/cloudflare";
import { logActivity } from "@/lib/activity";
import { requireAdmin } from "@/lib/admin-auth-guard";
import { isCloudflareRecordMissingError, resolveOwnedSubdomainTarget, validateDnsRecordInput } from "@/lib/dns-validation";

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

  const { subdomainId, type, name, content, ttl = 1, priority, proxied = false } = await req.json();

  if (!subdomainId || !type || !content) {
    return NextResponse.json(
      { error: "subdomainId, type, and content are required" },
      { status: 400 }
    );
  }

  const normalizedType = String(type).trim().toUpperCase();
  const parsedPriority =
    priority !== undefined && priority !== null && priority !== ""
      ? Number(priority)
      : undefined;
  const effectiveProxied =
    normalizedType === "A" || normalizedType === "AAAA" || normalizedType === "CNAME"
      ? Boolean(proxied)
      : false;
  const effectiveTtl = effectiveProxied ? 1 : (Number(ttl) || 1);

  const validation = validateDnsRecordInput(normalizedType, content, {
    priority: parsedPriority ?? null,
  });
  if (!validation.valid) {
    return NextResponse.json(
      { error: validation.error || `Invalid ${normalizedType} record value` },
      { status: 400 }
    );
  }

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
    rootDomain?.zone_id ||
    (await cloudflare.findZoneIdByDomain?.(subdomain.domain)) ||
    undefined;

  const isDuplicate = await cloudflare.detectDuplicateRecords(
    normalizedType,
    hostRes.relativeName,
    content,
    zoneId,
  );

  if (isDuplicate) {
    return NextResponse.json({ error: "This DNS record already exists" }, { status: 409 });
  }

  const cfPayload: Parameters<typeof cloudflare.createDnsRecord>[0] = {
    type: normalizedType,
    name: hostRes.relativeName,
    content,
    proxied: effectiveProxied,
    ttl: effectiveTtl,
    ...(parsedPriority !== undefined ? { priority: parsedPriority } : {}),
  };

  try {
    const cfRecord = await cloudflare.createDnsRecord(cfPayload, zoneId);

    const insertPayload: Record<string, unknown> = {
      type: normalizedType,
      name: hostRes.relativeName,
      content,
      ttl: effectiveTtl,
      proxied: effectiveProxied,
      status: "ACTIVE",
      cloudflare_id: cfRecord.result?.id ?? "",
      subdomain_id: subdomainId,
    };
    if (parsedPriority !== undefined) insertPayload.priority = parsedPriority;

    const { data: record, error: insertError } = await supabase
      .from("dns_records")
      .insert(insertPayload)
      .select("*")
      .single();

    if (insertError) {
      return NextResponse.json({ error: insertError.message }, { status: 500 });
    }

    await logActivity({
      userId: auth.userId,
      event: "ADMIN_DNS_CREATED",
      metadata: { subdomainId, type: normalizedType, name: hostRes.relativeName, content },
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

  const { id, type: requestedType, name, content, ttl, priority, proxied } = await req.json();
  if (!id) {
    return NextResponse.json({ error: "Record id is required" }, { status: 400 });
  }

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

  const nextContent = content !== undefined ? String(content) : String(existing.content);
  const nextPriority =
    priority !== undefined
      ? (priority === null || priority === "" ? null : Number(priority))
      : (existing.priority ?? null);
  const validation = validateDnsRecordInput(recordType, nextContent, {
    priority: nextPriority,
  });
  if (!validation.valid) {
    return NextResponse.json(
      { error: validation.error || `Invalid ${recordType} record value` },
      { status: 400 },
    );
  }

  const isProxiable = recordType === "A" || recordType === "AAAA" || recordType === "CNAME";
  const effectiveProxied = isProxiable ? Boolean(proxied ?? existing.proxied) : false;
  const effectiveTtl = effectiveProxied ? 1 : (Number(ttl ?? existing.ttl ?? 1) || 1);

  const { data: rootDomain } = subInfo?.domain
    ? await supabase.from("root_domains").select("zone_id").eq("domain", subInfo.domain).maybeSingle()
    : { data: null };
  const zoneId =
    rootDomain?.zone_id ||
    (subInfo?.domain ? await cloudflare.findZoneIdByDomain?.(subInfo.domain) : null) ||
    undefined;

  try {
    let cfId = existing.cloudflare_id as string | null;
    const cfParams: Parameters<typeof cloudflare.createDnsRecord>[0] = {
      type: recordType,
      name: nextName,
      content: nextContent,
      proxied: effectiveProxied,
      ttl: effectiveTtl,
      ...(nextPriority !== null ? { priority: nextPriority } : {}),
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

    const { data: record, error: updateError } = await supabase
      .from("dns_records")
      .update({
        name: nextName,
        content: nextContent,
        ttl: effectiveTtl,
        priority: nextPriority,
        proxied: effectiveProxied,
        ...(cfId && cfId !== existing.cloudflare_id ? { cloudflare_id: cfId } : {}),
      })
      .eq("id", id)
      .select("*, subdomain:subdomains(name, domain, user_id)")
      .single();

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
      rootDomain?.zone_id ||
      (subInfo?.domain ? await cloudflare.findZoneIdByDomain?.(subInfo.domain) : null) ||
      undefined;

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
