import { NextRequest, NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";
import * as cloudflare from "@/lib/cloudflare";
import { logActivity } from "@/lib/activity";
import { authorizeTokenScope, resolveAuthContext } from "@/lib/get-user-id";
import { hasUnresolvedAbuseFlags, inspectDnsTargetSafety } from "@/lib/abuse-detection";
import { isCloudflareRecordMissingError, validateDnsRecordInput } from "@/lib/dns-validation";
import { deleteSubdomainRows } from "@/lib/subdomain-delete";
import { cleanupDomainVerificationsForSubdomains } from "@/lib/platform-verifications";
import { camelCaseKeys } from "@/lib/transform";
import { validateNameservers } from "@/lib/validate-nameservers";
import { notify } from "@/lib/notifications";
import { checkPlanFeature } from "@/lib/subscription";

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await resolveAuthContext(req);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  const userId = auth.context.userId;

  const { id } = await params;

  const { data: subdomain } = await supabase
    .from("subdomains")
    .select("*, dns_records(*)")
    .eq("id", id)
    .eq("user_id", userId)
    .single();

  if (!subdomain) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const { data: rootDomain } = await supabase
    .from("root_domains")
    .select("zone_id")
    .eq("domain", subdomain.domain)
    .maybeSingle();

  const readPerm = await authorizeTokenScope(auth.context, {
    resource: "subdomains",
    operation: "READ",
    zoneId: rootDomain?.zone_id ?? null,
    domain: subdomain.domain,
    hostname: `${subdomain.name}.${subdomain.domain}`,
  }, req);
  if (!readPerm.allowed) {
    return NextResponse.json({ error: readPerm.error }, { status: readPerm.status });
  }

  const nameservers = typeof subdomain.nameservers === "string"
    ? JSON.parse(subdomain.nameservers)
    : subdomain.nameservers;

  return NextResponse.json({ subdomain: { ...camelCaseKeys(subdomain), nameservers } });
}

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
  const { target, proxied, type, dnsMode: newDnsMode, nameservers: rawNameservers } = await req.json();
  let nameservers = rawNameservers;

  const { data: subdomain } = await supabase
    .from("subdomains")
    .select("*, dns_records(*)")
    .eq("id", id)
    .eq("user_id", userId)
    .single();

  if (!subdomain) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  if (subdomain.status === "SUSPENDED") {
    return NextResponse.json(
      { error: "This subdomain is suspended and cannot be modified until restored by an administrator." },
      { status: 403 },
    );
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
        error: `Cloudflare zone_id is not configured for domain "${subdomain.domain}". Subdomain update refused until configured.`,
      },
      { status: 422 },
    );
  }
  const effectiveType = newDnsMode === "DELEGATED" ? "NS" : String(type ?? subdomain.type ?? "CNAME").toUpperCase();
  const updatePerm = await authorizeTokenScope(auth.context, {
    resource: "subdomains",
    operation: "UPDATE",
    zoneId,
    domain: subdomain.domain,
    hostname: `${subdomain.name}.${subdomain.domain}`,
    recordType: effectiveType,
  }, req);
  if (!updatePerm.allowed) {
    return NextResponse.json({ error: updatePerm.error }, { status: updatePerm.status });
  }

  // Gap 1: Re-run malware/internal-IP/phishing target safety checks on edits before touching Cloudflare
  const isTargetDelegated = newDnsMode === "DELEGATED" || (newDnsMode === undefined && subdomain.dns_mode === "DELEGATED");
  const candidateTarget = target !== undefined ? target : subdomain.target;

  if (!isTargetDelegated && candidateTarget && (target !== undefined || type !== undefined || newDnsMode !== undefined)) {
    const valCheck = validateDnsRecordInput(effectiveType, String(candidateTarget));
    if (!valCheck.valid) {
      return NextResponse.json(
        { error: valCheck.error || `Invalid ${effectiveType} target` },
        { status: 400 },
      );
    }

    const targetSafety = inspectDnsTargetSafety({
      type: effectiveType,
      name: subdomain.name,
      content: String(candidateTarget),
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
          subdomainId: id,
          event: "SECURITY_EVENT",
          description: `Blocked unsafe target update on "${subdomain.name}.${subdomain.domain}": ${targetSafety.reason}`,
          metadata: { id, type: effectiveType, target: candidateTarget, signals: targetSafety.signals },
          ip: req.headers.get("x-forwarded-for") ?? undefined,
          userAgent: req.headers.get("user-agent") ?? undefined,
        });
      } catch {}
      return NextResponse.json(
        { error: targetSafety.reason || "Unsafe DNS target blocked by security moderation." },
        { status: 403 },
      );
    }
  }

  if (isTargetDelegated && Array.isArray(rawNameservers)) {
    for (const ns of rawNameservers) {
      if (typeof ns !== "string") continue;
      const nsSafety = inspectDnsTargetSafety({
        type: "NS",
        name: subdomain.name,
        content: ns,
        targetDomain: subdomain.domain,
      });
      if (!nsSafety.allowed) {
        return NextResponse.json(
          { error: nsSafety.reason || "Unsafe nameserver target blocked by security moderation." },
          { status: 403 },
        );
      }
    }
  }

  if (!isTargetDelegated && (proxied === true || (proxied === undefined && subdomain.proxied)) && (await hasUnresolvedAbuseFlags(userId))) {
    return NextResponse.json(
      {
        error:
          "Cloudflare orange-cloud proxy cannot be used while your account has pending or rejected abuse flags.",
      },
      { status: 403 },
    );
  }

  try {
    const isStandard = newDnsMode !== "DELEGATED" && subdomain.dns_mode !== "DELEGATED";
    const switchingToDelegated = newDnsMode === "DELEGATED" && subdomain.dns_mode !== "DELEGATED";
    const switchingToStandard = newDnsMode !== "DELEGATED" && subdomain.dns_mode === "DELEGATED";

    if (switchingToDelegated) {
      const delegatedGate = await checkPlanFeature(userId, "delegated_ns");
      if (!delegatedGate.ok) {
        return NextResponse.json({ error: delegatedGate.error }, { status: 403 });
      }
      const nsResult = validateNameservers(nameservers);
      if (!nsResult.ok) {
        return NextResponse.json({ error: nsResult.error }, { status: 400 });
      }
      nameservers = nsResult.nameservers;

      const cfIds = new Set<string>();
      if (subdomain.cloudflare_id) cfIds.add(subdomain.cloudflare_id);
      for (const record of subdomain.dns_records || []) {
        if (record.cloudflare_id) cfIds.add(record.cloudflare_id as string);
      }
      for (const cfId of cfIds) {
        try {
          await cloudflare.deleteDnsRecord(cfId, zoneId);
        } catch (err) {
          if (!isCloudflareRecordMissingError(err)) throw err;
        }
      }
      await supabase.from("dns_records").delete().eq("subdomain_id", id);

      for (const ns of nameservers) {
        const cfRecord = await cloudflare.createDnsRecord({
          type: "NS",
          name: subdomain.name,
          content: ns,
          ttl: 3600,
        }, zoneId);
        if (cfRecord.result?.id) {
          await supabase.from("dns_records").insert({
            type: "NS",
            name: subdomain.name,
            content: ns,
            ttl: 3600,
            proxied: false,
            status: "ACTIVE",
            cloudflare_id: cfRecord.result.id,
            subdomain_id: id,
          });
        }
      }
    } else if (switchingToStandard) {
      for (const record of subdomain.dns_records || []) {
        if (record.cloudflare_id) {
          try {
            await cloudflare.deleteDnsRecord(record.cloudflare_id as string, zoneId);
          } catch (err) {
            if (!isCloudflareRecordMissingError(err)) throw err;
          }
        }
      }
      await supabase.from("dns_records").delete().eq("subdomain_id", id);

      const newTarget = target ?? subdomain.target;
      const newType = type ?? subdomain.type;
      const newProxied = proxied ?? subdomain.proxied;

      if (newTarget) {
        const cfRecord = await cloudflare.createDnsRecord({
          type: newType,
          name: subdomain.name,
          content: newTarget,
          proxied: newProxied,
          ttl: 1,
        }, zoneId);

        const cfId = cfRecord.result?.id ?? "";

        await supabase.from("subdomains").update({ cloudflare_id: cfId }).eq("id", id);

        if (cfId) {
          await supabase.from("dns_records").insert({
            type: newType,
            name: subdomain.name,
            content: newTarget,
            ttl: 1,
            proxied: newProxied,
            status: "ACTIVE",
            cloudflare_id: cfId,
            subdomain_id: id,
          });
        }
      }
    } else if (isStandard && subdomain.cloudflare_id) {
      await cloudflare.updateDnsRecord(subdomain.cloudflare_id, {
        type: type ?? subdomain.type,
        name: subdomain.name,
        content: target ?? subdomain.target,
        proxied: proxied ?? subdomain.proxied,
        ttl: 1,
      }, zoneId);
    }

    const updates: Record<string, unknown> = {};
    if (target !== undefined) updates.target = target;
    if (proxied !== undefined) updates.proxied = proxied;
    if (type !== undefined) updates.type = type;
    if (newDnsMode !== undefined) updates.dns_mode = newDnsMode;
    if (nameservers !== undefined) updates.nameservers = JSON.stringify(nameservers);

    const { data: updated } = await supabase
      .from("subdomains")
      .update(updates)
      .eq("id", id)
      .select("*, dns_records(*)")
      .single();

    await logActivity({
      userId,
      event: "SUBDOMAIN_UPDATED",
      metadata: { id, name: subdomain.name, target, proxied, type, dnsMode: newDnsMode },
      ip: req.headers.get("x-forwarded-for") ?? undefined,
      userAgent: req.headers.get("user-agent") ?? undefined,
    });

    try {
      await notify(userId, "subdomain_updated", {
        subdomainId: id,
        name: subdomain.name,
        domain: subdomain.domain,
        target: (updated?.target as string) ?? target ?? subdomain.target ?? "",
        proxied: Boolean(updated?.proxied ?? proxied ?? subdomain.proxied),
        dnsMode: String(updated?.dns_mode ?? newDnsMode ?? subdomain.dns_mode ?? "STANDARD"),
      });
    } catch {}

    return NextResponse.json({ subdomain: camelCaseKeys(updated) });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to update subdomain";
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

  const { data: subdomain } = await supabase
    .from("subdomains")
    .select("*, dns_records(*)")
    .eq("id", id)
    .eq("user_id", userId)
    .single();

  if (!subdomain) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  if (subdomain.status === "SUSPENDED") {
    return NextResponse.json(
      { error: "Suspended subdomains cannot be deleted. Please contact support or wait for admin review." },
      { status: 403 },
    );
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
        error: `Cloudflare zone_id is not configured for domain "${subdomain.domain}". Subdomain deletion refused until configured.`,
      },
      { status: 422 },
    );
  }
  const delPerm = await authorizeTokenScope(auth.context, {
    resource: "subdomains",
    operation: "DELETE",
    zoneId,
    domain: subdomain.domain,
    hostname: `${subdomain.name}.${subdomain.domain}`,
  }, req);
  if (!delPerm.allowed) {
    return NextResponse.json({ error: delPerm.error }, { status: delPerm.status });
  }

  try {
    const cfIdsToDelete = new Set<string>();
    if (subdomain.cloudflare_id) {
      cfIdsToDelete.add(subdomain.cloudflare_id);
    }
    for (const record of subdomain.dns_records || []) {
      if (record.cloudflare_id) {
        cfIdsToDelete.add(record.cloudflare_id);
      }
    }

    for (const cfId of cfIdsToDelete) {
      try {
        await cloudflare.deleteDnsRecord(cfId, zoneId);
      } catch (err) {
        if (!isCloudflareRecordMissingError(err)) {
          throw err;
        }
      }
    }

    await cleanupDomainVerificationsForSubdomains({
      subdomainIds: [id],
      mode: "delete",
      deleteDnsRecord: cloudflare.deleteDnsRecord,
    });

    const dbDel = await deleteSubdomainRows([id]);
    if (!dbDel.ok) {
      return NextResponse.json({ error: dbDel.error }, { status: 500 });
    }

    await logActivity({
      userId,
      event: "SUBDOMAIN_DELETED",
      metadata: { id, name: subdomain.name },
      ip: req.headers.get("x-forwarded-for") ?? undefined,
      userAgent: req.headers.get("user-agent") ?? undefined,
    });

    try {
      await notify(userId, "subdomain_deleted", {
        name: subdomain.name,
        domain: subdomain.domain,
      });
    } catch {}

    return NextResponse.json({ success: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to delete subdomain";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
