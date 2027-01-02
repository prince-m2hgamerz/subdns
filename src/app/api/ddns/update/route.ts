import { NextRequest, NextResponse } from "next/server";
import { isIP } from "node:net";
import { supabase } from "@/lib/supabase";
import {
  listDnsRecords,
  updateDnsRecord,
  createDnsRecord,
} from "@/lib/cloudflare";
import { logActivity } from "@/lib/activity";
import { applyRateLimit, getTrustedClientIp } from "@/lib/rate-limit";
import {
  authenticateRawApiKey,
  authorizeTokenScope,
  type AuthContext,
} from "@/lib/api-key-auth";
import {
  buildDnsDryRunDiff,
  classifyCloudflareRecordOwnership,
  computeLeaseUpdateFields,
  type DnsDryRunDiffResult,
} from "@/lib/dns-ownership";
import { inspectDnsTargetSafety } from "@/lib/abuse-detection";

function detectIp(req: NextRequest, myip?: string): string | null {
  if (myip && myip !== "AUTO") return myip.trim();
  const trusted = getTrustedClientIp(req.headers);
  return trusted || null;
}

function isValidIpForType(ip: string, type: string): boolean {
  const family = isIP(ip);
  if (type === "A") return family === 4;
  if (type === "AAAA") return family === 6;
  return false;
}

function parseBasicAuth(header: string): string | null {
  const match = header.match(/^Basic\s+(.+)$/i);
  if (!match) return null;
  try {
    const decoded = Buffer.from(match[1], "base64").toString("utf-8");
    const [, password] = decoded.split(":");
    return password || null;
  } catch {
    return null;
  }
}

async function authenticate(
  req: NextRequest
): Promise<{ authContext: AuthContext | null; userId: string | null; error?: string; status?: number }> {
  const authHeader = req.headers.get("authorization") || "";
  let key = "";

  if (/^Bearer\s+/i.test(authHeader)) {
    key = authHeader.replace(/^Bearer\s+/i, "").trim();
  } else if (/^Basic\s+/i.test(authHeader)) {
    key = parseBasicAuth(authHeader) || "";
  }

  if (!key) {
    const url = new URL(req.url);
    key = url.searchParams.get("user") || url.searchParams.get("password") || "";
  }

  if (!key) {
    return { authContext: null, userId: null, error: "badauth", status: 401 };
  }

  const auth = await authenticateRawApiKey(key);
  if (!auth.ok) {
    return {
      authContext: null,
      userId: null,
      error: auth.reason === "BANNED" ? "abuse" : "badauth",
      status: auth.status,
    };
  }

  return { authContext: auth.context, userId: auth.context.userId };
}

function isValidHostname(hostname: string): boolean {
  return /^[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(\.[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/.test(
    hostname
  );
}

function ddnsResponse(text: string, status: number) {
  return new NextResponse(text + "\n", {
    status,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

async function performSharedDdnsUpdate(params: {
  req: NextRequest;
  userId: string;
  subdomain: {
    id: string;
    name: string;
    domain: string;
    full_domain: string;
    cloudflare_id?: string | null;
  };
  zoneId?: string;
  hostname: string;
  type: string;
  ip: string;
  dryRun: boolean;
  adopt: boolean;
  leaseHours?: number | null;
  leaseDays?: number | null;
  staleWarnDays?: number | null;
  autoDeleteStale?: boolean;
}): Promise<
  | { kind: "dry_run"; diff: DnsDryRunDiffResult }
  | { kind: "conflict"; error: string; existingRecordId: string }
  | { kind: "unsafe"; error: string }
  | { kind: "ok"; changed: boolean; adopted: boolean; ownershipStatus: "owned" | "unmanaged" | "none" }
> {
  const { req, userId, subdomain, zoneId, hostname, type, ip, dryRun, adopt } = params;

  const ipSafety = inspectDnsTargetSafety({
    type,
    name: subdomain.name,
    content: ip,
    targetDomain: subdomain.domain,
  });
  if (!ipSafety.allowed) {
    return { kind: "unsafe", error: ipSafety.reason || "Disallowed IP address for public DNS" };
  }

  const [{ data: trackedRows }, existing] = await Promise.all([
    supabase
      .from("dns_records")
      .select("id, cloudflare_id, managed_by_subdns")
      .eq("subdomain_id", subdomain.id),
    listDnsRecords({ type, name: subdomain.name }, zoneId),
  ]);

  const record = existing.result?.find(
    (r) => r.name === hostname || r.name === subdomain.name,
  );
  const ownershipStatus = classifyCloudflareRecordOwnership({
    cfRecordId: record?.id,
    subdomainCloudflareId: subdomain.cloudflare_id,
    trackedRows: trackedRows || [],
  });

  const leaseFields = computeLeaseUpdateFields({
    leaseHours: params.leaseHours,
    leaseDays: params.leaseDays,
    staleWarnDays: params.staleWarnDays,
    autoDeleteStale: params.autoDeleteStale,
  });

  if (record && ownershipStatus === "unmanaged") {
    if (dryRun) {
      return {
        kind: "dry_run",
        diff: buildDnsDryRunDiff({
          action: adopt ? "adopt_and_update" : "blocked_unmanaged",
          ownershipStatus: "unmanaged",
          fqdn: hostname,
          type,
          before: {
            cloudflareId: record.id,
            content: record.content,
            ttl: record.ttl,
            proxied: record.proxied,
          },
          after: {
            content: ip,
            ttl: record.ttl,
            proxied: record.proxied,
            leaseExpiresAt: (leaseFields.lease_expires_at as string | undefined) ?? null,
          },
          warnings: adopt
            ? [`Will adopt existing Cloudflare record (${record.id}) into SubDNS ownership tracking.`]
            : [`Unmanaged Cloudflare record (${record.id}) exists; refusing to overwrite without adopt=true.`],
        }),
      };
    }

    if (!adopt) {
      return {
        kind: "conflict",
        error: `Refusing to overwrite unmanaged Cloudflare ${type} record for ${hostname}. Pass adopt=true to claim it.`,
        existingRecordId: record.id,
      };
    }
  }

  if (dryRun) {
    return {
      kind: "dry_run",
      diff: buildDnsDryRunDiff({
        action: !record ? "create" : record.content === ip ? "unchanged" : "update",
        ownershipStatus,
        fqdn: hostname,
        type,
        before: record
          ? {
              cloudflareId: record.id,
              content: record.content,
              ttl: record.ttl,
              proxied: record.proxied,
            }
          : null,
        after: {
          content: ip,
          ttl: record?.ttl ?? 1,
          proxied: record?.proxied ?? false,
          leaseExpiresAt: (leaseFields.lease_expires_at as string | undefined) ?? null,
        },
      }),
    };
  }

  let changed = true;
  let adoptedNow = false;
  const nowIso = new Date().toISOString();

  if (record) {
    if (ownershipStatus === "unmanaged" && adopt) {
      adoptedNow = true;
      await updateDnsRecord(record.id, { type, content: ip }, zoneId);
      const baseInsert = {
        type,
        name: subdomain.name,
        content: ip,
        ttl: record.ttl || 1,
        proxied: Boolean(record.proxied),
        status: "ACTIVE",
        cloudflare_id: record.id,
        subdomain_id: subdomain.id,
      };
      const { error: insErr } = await supabase.from("dns_records").insert({
        ...baseInsert,
        managed_by_subdns: true,
        adopted_at: nowIso,
        ...leaseFields,
      });
      if (insErr) {
        await supabase.from("dns_records").insert(baseInsert);
      }
    } else if (record.content === ip) {
      changed = false;
      const { error: hbErr } = await supabase
        .from("dns_records")
        .update({ status: "ACTIVE", ...leaseFields })
        .eq("cloudflare_id", record.id);
      if (hbErr) {
        await supabase
          .from("dns_records")
          .update({ status: "ACTIVE" })
          .eq("cloudflare_id", record.id);
      }
    } else {
      await updateDnsRecord(record.id, { type, content: ip }, zoneId);
      const { error: updErr } = await supabase
        .from("dns_records")
        .update({ content: ip, status: "ACTIVE", ...leaseFields })
        .eq("cloudflare_id", record.id);
      if (updErr) {
        await supabase
          .from("dns_records")
          .update({ content: ip, status: "ACTIVE" })
          .eq("cloudflare_id", record.id);
      }
    }
  } else {
    const cfRecord = await createDnsRecord(
      { type, name: subdomain.name, content: ip, ttl: 1 },
      zoneId,
    );
    if (cfRecord.result?.id) {
      const baseInsert = {
        type,
        name: subdomain.name,
        content: ip,
        ttl: 1,
        proxied: false,
        status: "ACTIVE",
        cloudflare_id: cfRecord.result.id,
        subdomain_id: subdomain.id,
      };
      const { error: insErr } = await supabase.from("dns_records").insert({
        ...baseInsert,
        managed_by_subdns: true,
        ...leaseFields,
      });
      if (insErr) {
        await supabase.from("dns_records").insert(baseInsert);
      }
    }
  }

  await logActivity({
    userId,
    subdomainId: subdomain.id,
    event: adoptedNow ? "DNS_RECORD_ADOPTED" : "DNS_UPDATED",
    description: adoptedNow
      ? `DDNS adopted & updated ${hostname} -> ${ip}`
      : `DDNS ${changed ? "update" : "heartbeat"} for ${hostname} -> ${ip}`,
    metadata: { type, ip, hostname, changed, adopted: adoptedNow },
    ip: req.headers.get("x-forwarded-for") ?? undefined,
    userAgent: req.headers.get("user-agent") ?? undefined,
  });

  return { kind: "ok", changed, adopted: adoptedNow, ownershipStatus };
}

export async function GET(req: NextRequest) {
  const { authContext, userId, error, status } = await authenticate(req);
  if (!userId || !authContext) {
    return ddnsResponse(error || "badauth", status || 401);
  }

  const rl = await applyRateLimit(req, "ddns-update", 30, 60, userId);
  if (!rl.allowed) {
    return ddnsResponse("abuse", 429);
  }

  const url = new URL(req.url);
  const hostname = url.searchParams.get("hostname") || "";
  const myip = url.searchParams.get("myip") || undefined;
  const type = (url.searchParams.get("type") || "A").toUpperCase();
  const dryRun = url.searchParams.get("dryRun") === "true";
  const adopt = url.searchParams.get("adopt") === "true";
  const leaseHoursRaw = url.searchParams.get("leaseHours");
  const leaseHours = leaseHoursRaw ? Number(leaseHoursRaw) : null;
  const autoDeleteStale = url.searchParams.get("autoDeleteStale") === "true";

  if (!hostname) {
    return ddnsResponse("notfqdn", 400);
  }

  if (!isValidHostname(hostname)) {
    return ddnsResponse("notfqdn", 400);
  }

  if (type !== "A" && type !== "AAAA") {
    return ddnsResponse("notfqdn", 400);
  }

  const { data: subdomain } = await supabase
    .from("subdomains")
    .select("id, name, domain, full_domain, status, user_id, cloudflare_id")
    .eq("full_domain", hostname)
    .single();

  if (!subdomain) {
    return ddnsResponse("nohost", 404);
  }

  if (subdomain.user_id !== userId) {
    return ddnsResponse("nohost", 404);
  }

  if (subdomain.status === "SUSPENDED") {
    return ddnsResponse("abuse", 403);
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

  const scopeCheck = await authorizeTokenScope(
    authContext,
    {
      resource: "dns",
      operation: "UPDATE",
      zoneId: zoneId || null,
      domain: subdomain.domain,
      hostname: subdomain.full_domain,
      recordType: type,
    },
    req
  );
  if (!scopeCheck.allowed) {
    return ddnsResponse("badauth", 403);
  }

  if (!zoneId) {
    return ddnsResponse("911", 422);
  }

  const ip = detectIp(req, myip);
  if (!ip || !isValidIpForType(ip, type)) {
    return ddnsResponse(myip && myip !== "AUTO" ? "badparam" : "911", 400);
  }

  try {
    const outcome = await performSharedDdnsUpdate({
      req,
      userId,
      subdomain,
      zoneId,
      hostname,
      type,
      ip,
      dryRun,
      adopt,
      leaseHours,
      autoDeleteStale,
    });

    if (outcome.kind === "dry_run") {
      return NextResponse.json(outcome.diff, { status: 200 });
    }
    if (outcome.kind === "unsafe") {
      return ddnsResponse("badparam", 403);
    }
    if (outcome.kind === "conflict") {
      return ddnsResponse("conflict", 409);
    }
    return ddnsResponse(`${outcome.changed ? "good" : "nochg"} ${ip}`, 200);
  } catch (err) {
    console.error("DDNS update error:", err);
    return ddnsResponse("911", 500);
  }
}

export async function POST(req: NextRequest) {
  const { authContext, userId, error, status } = await authenticate(req);
  if (!userId || !authContext) {
    return NextResponse.json({ error: error || "badauth" }, { status: status || 401 });
  }

  const rl = await applyRateLimit(req, "ddns-update", 30, 60, userId);
  if (!rl.allowed) {
    return NextResponse.json({ error: "abuse" }, { status: 429, headers: rl.headers });
  }

  let body: {
    hostname?: string;
    myip?: string;
    type?: string;
    dryRun?: boolean;
    adopt?: boolean;
    leaseHours?: number;
    leaseDays?: number;
    staleWarnDays?: number;
    autoDeleteStale?: boolean;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid body" }, { status: 400 });
  }

  const hostname = body.hostname || "";
  const myip = body.myip;
  const type = (body.type || "A").toUpperCase();

  if (!hostname) {
    return NextResponse.json({ error: "hostname required" }, { status: 400 });
  }

  if (!isValidHostname(hostname)) {
    return NextResponse.json({ error: "invalid hostname" }, { status: 400 });
  }

  if (type !== "A" && type !== "AAAA") {
    return NextResponse.json(
      { error: "type must be A or AAAA" },
      { status: 400 }
    );
  }

  const { data: subdomain } = await supabase
    .from("subdomains")
    .select("id, name, domain, full_domain, status, user_id, cloudflare_id")
    .eq("full_domain", hostname)
    .single();

  if (!subdomain || subdomain.user_id !== userId) {
    return NextResponse.json({ error: "nohost" }, { status: 404 });
  }

  if (subdomain.status === "SUSPENDED") {
    return NextResponse.json(
      { error: "Subdomain is suspended and cannot be updated via DDNS." },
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

  const scopeCheck = await authorizeTokenScope(
    authContext,
    {
      resource: "dns",
      operation: "UPDATE",
      zoneId: zoneId || null,
      domain: subdomain.domain,
      hostname: subdomain.full_domain,
      recordType: type,
    },
    req
  );
  if (!scopeCheck.allowed) {
    return NextResponse.json({ error: scopeCheck.error }, { status: 403 });
  }

  if (!zoneId) {
    return NextResponse.json(
      {
        error: `Cloudflare zone_id is not configured for domain "${subdomain.domain}". DDNS update refused.`,
      },
      { status: 422 },
    );
  }

  const ip = detectIp(req, myip);
  if (!ip || !isValidIpForType(ip, type)) {
    return NextResponse.json({ error: `Invalid IP address for ${type} record` }, { status: 400 });
  }

  try {
    const outcome = await performSharedDdnsUpdate({
      req,
      userId,
      subdomain,
      zoneId,
      hostname,
      type,
      ip,
      dryRun: body.dryRun === true,
      adopt: body.adopt === true,
      leaseHours: body.leaseHours,
      leaseDays: body.leaseDays,
      staleWarnDays: body.staleWarnDays,
      autoDeleteStale: body.autoDeleteStale,
    });

    if (outcome.kind === "dry_run") {
      return NextResponse.json(outcome.diff, { status: 200 });
    }
    if (outcome.kind === "unsafe") {
      return NextResponse.json({ error: outcome.error }, { status: 403 });
    }
    if (outcome.kind === "conflict") {
      return NextResponse.json(
        {
          error: outcome.error,
          code: "UNMANAGED_RECORD_EXISTS",
          existingRecordId: outcome.existingRecordId,
        },
        { status: 409 },
      );
    }

    return NextResponse.json({
      status: outcome.changed ? "good" : "nochg",
      ip,
      hostname,
      type,
      adopted: outcome.adopted,
    });
  } catch (err) {
    console.error("DDNS update error:", err);
    return NextResponse.json({ error: "911" }, { status: 500 });
  }
}
