import crypto from "node:crypto";
import type { NextRequest } from "next/server";
import { supabase as defaultSupabase } from "@/lib/supabase";
import * as defaultCloudflare from "@/lib/cloudflare";
import { logActivity as defaultLogActivity } from "@/lib/activity";
import { authorizeTokenScope as defaultAuthorizeTokenScope, type AuthContext } from "@/lib/get-user-id";
import { inspectDnsTargetSafety } from "@/lib/abuse-detection";
import { isCanonicalHostWithinBoundary, isCloudflareRecordMissingError, normalizeDnsName } from "@/lib/dns-validation";
import { getEffectiveUserPlan as defaultGetEffectiveUserPlan } from "@/lib/subscription";
import { notify as defaultNotify } from "@/lib/notifications";
import {
  parseNetlifyVerificationToken,
  parseVercelDomainVerifyValue,
  validateVercelHostnameOwnership,
} from "@/lib/platform-guides";

export type VerificationProvider = "vercel" | "netlify";
export type VerificationStatus = "PENDING_APPROVAL" | "ACTIVE" | "REJECTED" | "REVOKED";

export interface DomainVerificationRow {
  id: string;
  user_id: string;
  subdomain_id: string;
  provider: VerificationProvider;
  status: VerificationStatus;
  scope_type: string;
  record_name: string;
  fqdn: string;
  target_hostname: string;
  value: string;
  cloudflare_id: string | null;
  review_note: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface VerificationDeps {
  supabase?: typeof defaultSupabase;
  cloudflare?: Pick<typeof defaultCloudflare, "listDnsRecords" | "createDnsRecord" | "deleteDnsRecord">;
  authorizeTokenScope?: typeof defaultAuthorizeTokenScope;
  getEffectiveUserPlan?: typeof defaultGetEffectiveUserPlan;
  logActivity?: typeof defaultLogActivity;
  notify?: typeof defaultNotify;
  now?: () => Date;
}

export function sanitizeVerificationRow(row: DomainVerificationRow) {
  return {
    id: row.id,
    userId: row.user_id,
    subdomainId: row.subdomain_id,
    provider: row.provider,
    status: row.status,
    scopeType: row.scope_type,
    recordName: row.record_name,
    fqdn: row.fqdn,
    targetHostname: row.target_hostname,
    value: row.value,
    cloudflareId: row.cloudflare_id,
    reviewNote: row.review_note,
    reviewedAt: row.reviewed_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function listSubdomainVerifications(
  userId: string,
  subdomainId: string,
  deps: VerificationDeps = {},
) {
  const sb = deps.supabase ?? defaultSupabase;
  const { data, error } = await sb
    .from("domain_verifications")
    .select("*")
    .eq("subdomain_id", subdomainId)
    .eq("user_id", userId)
    .order("created_at", { ascending: false });

  if (error) {
    return { ok: false as const, status: 500, error: error.message };
  }

  return {
    ok: true as const,
    verifications: ((data ?? []) as DomainVerificationRow[]).map(sanitizeVerificationRow),
  };
}

export async function createPlatformVerification(
  params: {
    subdomainId: string;
    provider: string;
    value: string;
    targetHostname?: string;
    authContext: AuthContext;
    req?: NextRequest;
  },
  deps: VerificationDeps = {},
): Promise<
  | { ok: true; status: number; verification: ReturnType<typeof sanitizeVerificationRow>; message: string }
  | { ok: false; status: number; error: string }
> {
  const sb = deps.supabase ?? defaultSupabase;
  const cf = deps.cloudflare ?? defaultCloudflare;
  const scopeFn = deps.authorizeTokenScope ?? defaultAuthorizeTokenScope;
  const planFn = deps.getEffectiveUserPlan ?? defaultGetEffectiveUserPlan;
  const logFn = deps.logActivity ?? defaultLogActivity;
  const nowIso = (deps.now?.() ?? new Date()).toISOString();

  const provider = String(params.provider || "").trim().toLowerCase();
  if (provider !== "vercel" && provider !== "netlify") {
    return {
      ok: false,
      status: 400,
      error: 'Verification provider must be "vercel" or "netlify".',
    };
  }

  const { data: subdomain } = await sb
    .from("subdomains")
    .select("id, user_id, name, domain, full_domain, status")
    .eq("id", params.subdomainId)
    .eq("user_id", params.authContext.userId)
    .single();

  if (!subdomain) {
    return { ok: false, status: 404, error: "Subdomain not found" };
  }

  if (subdomain.status === "SUSPENDED") {
    return {
      ok: false,
      status: 403,
      error: "This subdomain is suspended. Verification records cannot be added until restored by an administrator.",
    };
  }

  const subDomainName = String(subdomain.name);
  const rootDomainName = String(subdomain.domain);
  const baseFqdn = `${normalizeDnsName(subDomainName)}.${normalizeDnsName(rootDomainName)}`;

  const { data: rootDomain } = await sb
    .from("root_domains")
    .select("zone_id")
    .eq("domain", rootDomainName)
    .maybeSingle();

  const zoneId =
    typeof rootDomain?.zone_id === "string" && rootDomain.zone_id.trim()
      ? rootDomain.zone_id.trim()
      : "";

  if (provider === "vercel") {
    if (!zoneId) {
      return {
        ok: false,
        status: 422,
        error: `Cloudflare zone_id is not configured for domain "${rootDomainName}". Verification DNS write refused.`,
      };
    }

    const parsed = parseVercelDomainVerifyValue(params.value);
    if (!parsed.ok) {
      return { ok: false, status: 400, error: parsed.error };
    }

    const ownership = validateVercelHostnameOwnership(parsed.hostname, subDomainName, rootDomainName);
    if (!ownership.ok) {
      return { ok: false, status: 403, error: ownership.error };
    }

    const perm = await scopeFn(
      params.authContext,
      {
        resource: "dns",
        operation: "CREATE",
        zoneId,
        domain: rootDomainName,
        hostname: ownership.hostname,
        recordType: "TXT",
      },
      params.req,
    );
    if (!perm.allowed) {
      return { ok: false, status: perm.status, error: perm.error };
    }

    const safety = inspectDnsTargetSafety({
      type: "TXT",
      name: "_vercel",
      content: parsed.normalizedValue,
      targetDomain: rootDomainName,
    });
    if (!safety.allowed) {
      return {
        ok: false,
        status: 403,
        error: safety.reason || "Verification value blocked by security moderation.",
      };
    }

    const [{ count: recordCount }, { count: activeVerCount }, effective] = await Promise.all([
      sb
        .from("dns_records")
        .select("id, subdomains!inner(user_id)", { count: "exact", head: true })
        .eq("subdomains.user_id", params.authContext.userId),
      sb
        .from("domain_verifications")
        .select("id", { count: "exact", head: true })
        .eq("user_id", params.authContext.userId)
        .eq("status", "ACTIVE"),
      planFn(params.authContext.userId),
    ]);
    if ((recordCount ?? 0) + (activeVerCount ?? 0) >= effective.plan.maxDnsRecords) {
      return {
        ok: false,
        status: 403,
        error: `DNS record limit (${effective.plan.maxDnsRecords}) reached for your ${effective.plan.name} plan.`,
      };
    }

    const vercelFqdn = `_vercel.${normalizeDnsName(rootDomainName)}`;
    const { data: existingDbSame } = await sb
      .from("domain_verifications")
      .select("id")
      .eq("subdomain_id", subdomain.id)
      .eq("provider", "vercel")
      .eq("status", "ACTIVE")
      .eq("value", parsed.normalizedValue)
      .maybeSingle();

    if (existingDbSame) {
      return { ok: false, status: 409, error: "This Vercel verification record already exists." };
    }

    const existingCf = await cf
      .listDnsRecords({ type: "TXT", name: vercelFqdn }, zoneId)
      .catch(() => ({ result: [] }));
    const duplicateInCf = (existingCf.result || []).some(
      (r) => String(r.content || "").replace(/^"|"$/g, "") === parsed.normalizedValue,
    );
    if (duplicateInCf) {
      return { ok: false, status: 409, error: "This Vercel verification TXT value already exists in Cloudflare." };
    }

    const cfRes = await cf.createDnsRecord(
      {
        type: "TXT",
        name: "_vercel",
        content: parsed.normalizedValue,
        ttl: 1,
        proxied: false,
        comment: `Vercel verification for ${ownership.hostname}`.slice(0, 100),
      },
      zoneId,
    );
    const cfId = cfRes.result?.id || null;

    const verId = crypto.randomUUID();
    const { data: inserted, error: insErr } = await sb
      .from("domain_verifications")
      .insert({
        id: verId,
        user_id: params.authContext.userId,
        subdomain_id: subdomain.id,
        provider: "vercel",
        status: "ACTIVE",
        scope_type: "root_shared",
        record_name: "_vercel",
        fqdn: vercelFqdn,
        target_hostname: ownership.hostname,
        value: parsed.normalizedValue,
        cloudflare_id: cfId,
        created_at: nowIso,
        updated_at: nowIso,
      })
      .select("*")
      .single();

    if (insErr || !inserted) {
      if (cfId) {
        try {
          await cf.deleteDnsRecord(cfId, zoneId);
        } catch {}
      }
      return {
        ok: false,
        status: 500,
        error: insErr?.message || "Failed to persist Vercel verification record",
      };
    }

    await logFn({
      userId: params.authContext.userId,
      subdomainId: subdomain.id,
      event: "VERIFICATION_CREATED",
      description: `Added Vercel _vercel TXT verification for ${ownership.hostname}`,
      metadata: {
        provider: "vercel",
        fqdn: vercelFqdn,
        targetHostname: ownership.hostname,
        cloudflareId: cfId,
      },
      ip: params.req?.headers.get("x-forwarded-for") ?? undefined,
      userAgent: params.req?.headers.get("user-agent") ?? undefined,
    });

    return {
      ok: true,
      status: 201,
      verification: sanitizeVerificationRow(inserted as DomainVerificationRow),
      message: `Added Vercel verification TXT at ${vercelFqdn} for ${ownership.hostname}.`,
    };
  }

  // Netlify parent-level token -> admin approval queue, NEVER published automatically
  const parsedNetlify = parseNetlifyVerificationToken(params.value);
  if (!parsedNetlify.ok) {
    return { ok: false, status: 400, error: parsedNetlify.error };
  }

  const targetHostname = params.targetHostname?.trim()
    ? normalizeDnsName(params.targetHostname)
    : baseFqdn;

  if (
    targetHostname === normalizeDnsName(rootDomainName) ||
    !isCanonicalHostWithinBoundary(targetHostname, baseFqdn, {
      allowExact: true,
      allowChildren: true,
    })
  ) {
    return {
      ok: false,
      status: 403,
      error: `Target hostname "${targetHostname}" is outside your owned subdomain "${baseFqdn}".`,
    };
  }

  const perm = await scopeFn(
    params.authContext,
    {
      resource: "dns",
      operation: "CREATE",
      zoneId: zoneId || null,
      domain: rootDomainName,
      hostname: targetHostname,
      recordType: "TXT",
    },
    params.req,
  );
  if (!perm.allowed) {
    return { ok: false, status: perm.status, error: perm.error };
  }

  const safety = inspectDnsTargetSafety({
    type: "TXT",
    name: "verified-for-netlify",
    content: parsedNetlify.normalizedValue,
    targetDomain: rootDomainName,
  });
  if (!safety.allowed) {
    return {
      ok: false,
      status: 403,
      error: safety.reason || "Verification value blocked by security moderation.",
    };
  }

  const { data: existingQueue } = await sb
    .from("domain_verifications")
    .select("id, status")
    .eq("subdomain_id", subdomain.id)
    .eq("provider", "netlify")
    .eq("value", parsedNetlify.normalizedValue)
    .in("status", ["PENDING_APPROVAL", "ACTIVE"]);

  if (Array.isArray(existingQueue) && existingQueue.length > 0) {
    return {
      ok: false,
      status: 409,
      error: "This Netlify verification token is already queued or active for this subdomain.",
    };
  }

  const netlifyFqdn = `verified-for-netlify.${normalizeDnsName(rootDomainName)}`;
  const verId = crypto.randomUUID();
  const { data: inserted, error: insErr } = await sb
    .from("domain_verifications")
    .insert({
      id: verId,
      user_id: params.authContext.userId,
      subdomain_id: subdomain.id,
      provider: "netlify",
      status: "PENDING_APPROVAL",
      scope_type: "root_shared",
      record_name: "verified-for-netlify",
      fqdn: netlifyFqdn,
      target_hostname: targetHostname,
      value: parsedNetlify.normalizedValue,
      cloudflare_id: null,
      created_at: nowIso,
      updated_at: nowIso,
    })
    .select("*")
    .single();

  if (insErr || !inserted) {
    return {
      ok: false,
      status: 500,
      error: insErr?.message || "Failed to queue Netlify verification request",
    };
  }

  await logFn({
    userId: params.authContext.userId,
    subdomainId: subdomain.id,
    event: "NETLIFY_VERIFICATION_QUEUED",
    description: `Queued parent-level verified-for-netlify TXT for admin review (${targetHostname})`,
    metadata: {
      provider: "netlify",
      fqdn: netlifyFqdn,
      targetHostname,
      verificationId: verId,
    },
    ip: params.req?.headers.get("x-forwarded-for") ?? undefined,
    userAgent: params.req?.headers.get("user-agent") ?? undefined,
  });

  return {
    ok: true,
    status: 202,
    verification: sanitizeVerificationRow(inserted as DomainVerificationRow),
    message:
      "Submitted for admin review. Because Netlify requires a parent-level verified-for-netlify TXT record on the root domain, an administrator must approve it before publishing.",
  };
}

export async function deleteUserVerificationRecord(
  params: {
    verificationId: string;
    subdomainId?: string;
    authContext: AuthContext;
    req?: NextRequest;
  },
  deps: VerificationDeps = {},
): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  const sb = deps.supabase ?? defaultSupabase;
  const cf = deps.cloudflare ?? defaultCloudflare;
  const scopeFn = deps.authorizeTokenScope ?? defaultAuthorizeTokenScope;
  const logFn = deps.logActivity ?? defaultLogActivity;

  let query = sb
    .from("domain_verifications")
    .select("*")
    .eq("id", params.verificationId)
    .eq("user_id", params.authContext.userId);
  if (params.subdomainId) {
    query = query.eq("subdomain_id", params.subdomainId);
  }
  const { data: rowData } = await query.maybeSingle();
  const row = rowData as DomainVerificationRow | null;

  if (!row) {
    return { ok: false, status: 404, error: "Verification record not found" };
  }

  const { data: sub } = await sb
    .from("subdomains")
    .select("id, name, domain, full_domain, status")
    .eq("id", row.subdomain_id)
    .maybeSingle();

  const { data: rootDomain } = sub?.domain
    ? await sb.from("root_domains").select("zone_id").eq("domain", sub.domain).maybeSingle()
    : { data: null };
  const zoneId =
    typeof rootDomain?.zone_id === "string" && rootDomain.zone_id.trim()
      ? rootDomain.zone_id.trim()
      : "";

  const perm = await scopeFn(
    params.authContext,
    {
      resource: "dns",
      operation: "DELETE",
      zoneId: zoneId || null,
      domain: sub?.domain ?? null,
      hostname: row.target_hostname || sub?.full_domain || row.fqdn,
      recordType: "TXT",
    },
    params.req,
  );
  if (!perm.allowed) {
    return { ok: false, status: perm.status, error: perm.error };
  }

  if (row.cloudflare_id) {
    if (!zoneId) {
      return {
        ok: false,
        status: 422,
        error: `Cloudflare zone_id is not configured for domain "${sub?.domain || "unknown"}". Verification deletion refused.`,
      };
    }
    try {
      await cf.deleteDnsRecord(row.cloudflare_id, zoneId);
    } catch (err) {
      if (!isCloudflareRecordMissingError(err)) {
        return {
          ok: false,
          status: 502,
          error: err instanceof Error ? err.message : "Failed to delete Cloudflare verification record",
        };
      }
    }
  }

  const { error: delErr } = await sb
    .from("domain_verifications")
    .delete()
    .eq("id", row.id)
    .eq("user_id", params.authContext.userId);

  if (delErr) {
    return { ok: false, status: 500, error: delErr.message };
  }

  await logFn({
    userId: params.authContext.userId,
    subdomainId: row.subdomain_id,
    event: "VERIFICATION_DELETED",
    description: `Deleted ${row.provider} verification record (${row.fqdn})`,
    metadata: { verificationId: row.id, provider: row.provider, targetHostname: row.target_hostname },
    ip: params.req?.headers.get("x-forwarded-for") ?? undefined,
    userAgent: params.req?.headers.get("user-agent") ?? undefined,
  });

  return { ok: true };
}

function isMissingVerificationTable(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  const code = String(err.code || "");
  const msg = String(err.message || "");
  return code === "42P01" || code === "PGRST205" || /does not exist|could not find the table/i.test(msg);
}

/**
 * Removes verification TXT records owned by the given subdomain(s) from Cloudflare
 * and either deletes (`mode: "delete"`) or revokes (`mode: "suspend"`) their DB rows.
 */
export async function cleanupDomainVerificationsForSubdomains(params: {
  subdomainIds: string[];
  mode: "delete" | "suspend";
  supabase?: typeof defaultSupabase;
  deleteDnsRecord?: typeof defaultCloudflare.deleteDnsRecord;
  warnLog?: (msg: string) => void;
}): Promise<{ removedCount: number; failedCount: number }> {
  if (params.subdomainIds.length === 0) return { removedCount: 0, failedCount: 0 };

  const sb = params.supabase ?? defaultSupabase;
  const delDns = params.deleteDnsRecord ?? defaultCloudflare.deleteDnsRecord;
  const warnLog = params.warnLog ?? ((m: string) => console.warn(m));
  const nowIso = new Date().toISOString();

  const { data: rows, error } = await sb
    .from("domain_verifications")
    .select("*")
    .in("subdomain_id", params.subdomainIds);

  if (error) {
    if (isMissingVerificationTable(error)) return { removedCount: 0, failedCount: 0 };
    warnLog(`[domain-verifications] Failed querying verification rows: ${error.message}`);
    return { removedCount: 0, failedCount: 0 };
  }

  const verRows = (rows ?? []) as DomainVerificationRow[];
  if (verRows.length === 0) return { removedCount: 0, failedCount: 0 };

  const [{ data: subs }, { data: rootDomains }] = await Promise.all([
    sb.from("subdomains").select("id, domain").in("id", params.subdomainIds),
    sb.from("root_domains").select("domain, zone_id"),
  ]);

  const domainBySubId = new Map<string, string>(
    ((subs ?? []) as Array<{ id: string; domain: string }>).map((s) => [s.id, s.domain]),
  );
  const zoneByDomain = new Map<string, string>(
    ((rootDomains ?? []) as Array<{ domain: string; zone_id?: string | null }>)
      .filter((r) => typeof r.zone_id === "string" && r.zone_id.trim().length > 0)
      .map((r) => [String(r.domain).toLowerCase(), String(r.zone_id).trim()]),
  );

  let removedCount = 0;
  let failedCount = 0;

  for (const row of verRows) {
    const subDomain = domainBySubId.get(row.subdomain_id) || row.fqdn.split(".").slice(1).join(".");
    const zoneId = zoneByDomain.get(subDomain.toLowerCase()) || "";

    let cfRemoved = !row.cloudflare_id;
    if (row.cloudflare_id) {
      if (!zoneId) {
        failedCount += 1;
        warnLog(
          `[domain-verifications] Skipping Cloudflare cleanup for ${row.id} (${row.fqdn}): missing zone_id`,
        );
      } else {
        try {
          await delDns(row.cloudflare_id, zoneId);
          cfRemoved = true;
          removedCount += 1;
        } catch (err) {
          if (isCloudflareRecordMissingError(err)) {
            cfRemoved = true;
          } else {
            failedCount += 1;
            warnLog(
              `[domain-verifications] Failed deleting CF record ${row.cloudflare_id}: ${err instanceof Error ? err.message : String(err)}`,
            );
          }
        }
      }
    }

    if (params.mode === "delete") {
      if (cfRemoved) {
        await sb.from("domain_verifications").delete().eq("id", row.id);
      }
    } else {
      await sb
        .from("domain_verifications")
        .update({
          status: "REVOKED",
          ...(cfRemoved ? { cloudflare_id: null } : {}),
          updated_at: nowIso,
        })
        .eq("id", row.id);
    }
  }

  return { removedCount, failedCount };
}

export async function adminReviewVerification(
  params: {
    verificationId: string;
    action: "approve" | "reject" | "revoke";
    reviewNote?: string | null;
    adminUserId: string;
    req?: NextRequest;
  },
  deps: VerificationDeps = {},
): Promise<
  | { ok: true; verification: ReturnType<typeof sanitizeVerificationRow> }
  | { ok: false; status: number; error: string }
> {
  const sb = deps.supabase ?? defaultSupabase;
  const cf = deps.cloudflare ?? defaultCloudflare;
  const logFn = deps.logActivity ?? defaultLogActivity;
  const notifyFn = deps.notify ?? defaultNotify;
  const nowIso = (deps.now?.() ?? new Date()).toISOString();

  const { data: rowData } = await sb
    .from("domain_verifications")
    .select("*")
    .eq("id", params.verificationId)
    .maybeSingle();

  const row = rowData as DomainVerificationRow | null;
  if (!row) {
    return { ok: false, status: 404, error: "Verification request not found" };
  }

  const { data: sub } = await sb
    .from("subdomains")
    .select("id, user_id, name, domain, full_domain, status")
    .eq("id", row.subdomain_id)
    .maybeSingle();

  const domainName = sub?.domain || row.fqdn.split(".").slice(1).join(".");
  const { data: rootDomain } = await sb
    .from("root_domains")
    .select("zone_id")
    .eq("domain", domainName)
    .maybeSingle();
  const zoneId =
    typeof rootDomain?.zone_id === "string" && rootDomain.zone_id.trim()
      ? rootDomain.zone_id.trim()
      : "";

  if (params.action === "approve") {
    if (sub?.status === "SUSPENDED") {
      return {
        ok: false,
        status: 409,
        error: "Cannot approve verification for a suspended subdomain.",
      };
    }
    if (!zoneId) {
      return {
        ok: false,
        status: 422,
        error: `Cloudflare zone_id is not configured for domain "${domainName}". Publishing refused.`,
      };
    }

    let cfId = row.cloudflare_id;
    if (!cfId) {
      const existingCf = await cf
        .listDnsRecords({ type: "TXT", name: row.fqdn }, zoneId)
        .catch(() => ({ result: [] }));
      const matching = (existingCf.result || []).find(
        (r) => String(r.content || "").replace(/^"|"$/g, "") === row.value,
      );
      if (matching?.id) {
        cfId = matching.id;
      } else {
        const created = await cf.createDnsRecord(
          {
            type: "TXT",
            name: row.record_name,
            content: row.value,
            ttl: 1,
            proxied: false,
            comment: `Approved ${row.provider} verification for ${row.target_hostname}`.slice(0, 100),
          },
          zoneId,
        );
        cfId = created.result?.id || null;
      }
    }

    const { data: updated, error: updErr } = await sb
      .from("domain_verifications")
      .update({
        status: "ACTIVE",
        cloudflare_id: cfId,
        review_note: params.reviewNote ?? null,
        reviewed_by: params.adminUserId,
        reviewed_at: nowIso,
        updated_at: nowIso,
      })
      .eq("id", row.id)
      .select("*")
      .single();

    if (updErr || !updated) {
      return { ok: false, status: 500, error: updErr?.message || "Failed to update verification" };
    }

    await logFn({
      userId: params.adminUserId,
      subdomainId: row.subdomain_id,
      event: "ADMIN_VERIFICATION_APPROVED",
      description: `Approved ${row.provider} verification ${row.fqdn} for ${row.target_hostname}`,
      metadata: { verificationId: row.id, provider: row.provider, targetHostname: row.target_hostname },
      ip: params.req?.headers.get("x-forwarded-for") ?? undefined,
      userAgent: params.req?.headers.get("user-agent") ?? undefined,
    });

    if (row.user_id) {
      try {
        await notifyFn(row.user_id, "dns_created", {
          subdomainId: row.subdomain_id,
          subdomainName: row.target_hostname,
          recordType: "TXT",
          recordName: row.fqdn,
        });
      } catch {}
    }

    return { ok: true, verification: sanitizeVerificationRow(updated as DomainVerificationRow) };
  }

  // reject or revoke
  if (row.cloudflare_id) {
    if (!zoneId) {
      return {
        ok: false,
        status: 422,
        error: `Cloudflare zone_id is not configured for domain "${domainName}". Removal refused.`,
      };
    }
    try {
      await cf.deleteDnsRecord(row.cloudflare_id, zoneId);
    } catch (err) {
      if (!isCloudflareRecordMissingError(err)) {
        return {
          ok: false,
          status: 502,
          error: err instanceof Error ? err.message : "Failed to remove Cloudflare verification record",
        };
      }
    }
  }

  const nextStatus: VerificationStatus = params.action === "revoke" ? "REVOKED" : "REJECTED";
  const { data: updated, error: updErr } = await sb
    .from("domain_verifications")
    .update({
      status: nextStatus,
      cloudflare_id: null,
      review_note: params.reviewNote ?? null,
      reviewed_by: params.adminUserId,
      reviewed_at: nowIso,
      updated_at: nowIso,
    })
    .eq("id", row.id)
    .select("*")
    .single();

  if (updErr || !updated) {
    return { ok: false, status: 500, error: updErr?.message || "Failed to update verification" };
  }

  await logFn({
    userId: params.adminUserId,
    subdomainId: row.subdomain_id,
    event: params.action === "revoke" ? "ADMIN_VERIFICATION_REVOKED" : "ADMIN_VERIFICATION_REJECTED",
    description: `${nextStatus} ${row.provider} verification for ${row.target_hostname}`,
    metadata: { verificationId: row.id, provider: row.provider, targetHostname: row.target_hostname },
    ip: params.req?.headers.get("x-forwarded-for") ?? undefined,
    userAgent: params.req?.headers.get("user-agent") ?? undefined,
  });

  return { ok: true, verification: sanitizeVerificationRow(updated as DomainVerificationRow) };
}
