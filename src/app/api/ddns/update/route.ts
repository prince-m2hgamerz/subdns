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
    .select("id, name, domain, full_domain, user_id, cloudflare_id")
    .eq("full_domain", hostname)
    .single();

  if (!subdomain) {
    return ddnsResponse("nohost", 404);
  }

  if (subdomain.user_id !== userId) {
    return ddnsResponse("nohost", 404);
  }

  const { data: rootDomain } = await supabase
    .from("root_domains")
    .select("zone_id")
    .eq("domain", subdomain.domain)
    .maybeSingle();

  const zoneId = rootDomain?.zone_id || undefined;

  const scopeCheck = await authorizeTokenScope(
    authContext,
    {
      resource: "dns",
      operation: "UPDATE",
      zoneId: zoneId ?? null,
      domain: subdomain.domain,
      hostname: subdomain.full_domain,
      recordType: type,
    },
    req
  );
  if (!scopeCheck.allowed) {
    return ddnsResponse("badauth", 403);
  }

  const ip = detectIp(req, myip);
  if (!ip || !isValidIpForType(ip, type)) {
    return ddnsResponse(myip && myip !== "AUTO" ? "badparam" : "911", 400);
  }

  try {
    const existing = await listDnsRecords(
      { type, name: subdomain.name },
      zoneId
    );

    const record = existing.result?.find(
      (r) => r.name === hostname || r.name === subdomain.name
    );

    if (record) {
      if (record.content === ip) {
        await logActivity({
          userId,
          subdomainId: subdomain.id,
          event: "DNS_UPDATED",
          description: `DDNS no-change for ${hostname} -> ${ip}`,
          metadata: { type, ip, hostname, changed: false },
          ip: req.headers.get("x-forwarded-for") ?? undefined,
          userAgent: req.headers.get("user-agent") ?? undefined,
        });

        return ddnsResponse(`nochg ${ip}`, 200);
      }

      await updateDnsRecord(record.id, { type, content: ip }, zoneId);

      await supabase
        .from("dns_records")
        .update({ content: ip, status: "ACTIVE" })
        .eq("cloudflare_id", record.id);
    } else {
      const cfRecord = await createDnsRecord(
        { type, name: subdomain.name, content: ip, ttl: 1 },
        zoneId
      );

      if (cfRecord.result?.id) {
        await supabase.from("dns_records").insert({
          type,
          name: subdomain.name,
          content: ip,
          ttl: 1,
          proxied: false,
          status: "ACTIVE",
          cloudflare_id: cfRecord.result.id,
          subdomain_id: subdomain.id,
        });
      }
    }

    await logActivity({
      userId,
      subdomainId: subdomain.id,
      event: "DNS_UPDATED",
      description: `DDNS update for ${hostname} -> ${ip}`,
      metadata: { type, ip, hostname, changed: true },
      ip: req.headers.get("x-forwarded-for") ?? undefined,
      userAgent: req.headers.get("user-agent") ?? undefined,
    });

    return ddnsResponse(`good ${ip}`, 200);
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

  let body: { hostname?: string; myip?: string; type?: string };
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
    .select("id, name, domain, full_domain, user_id, cloudflare_id")
    .eq("full_domain", hostname)
    .single();

  if (!subdomain || subdomain.user_id !== userId) {
    return NextResponse.json({ error: "nohost" }, { status: 404 });
  }

  const { data: rootDomain } = await supabase
    .from("root_domains")
    .select("zone_id")
    .eq("domain", subdomain.domain)
    .maybeSingle();

  const zoneId = rootDomain?.zone_id || undefined;

  const scopeCheck = await authorizeTokenScope(
    authContext,
    {
      resource: "dns",
      operation: "UPDATE",
      zoneId: zoneId ?? null,
      domain: subdomain.domain,
      hostname: subdomain.full_domain,
      recordType: type,
    },
    req
  );
  if (!scopeCheck.allowed) {
    return NextResponse.json({ error: scopeCheck.error }, { status: 403 });
  }

  const ip = detectIp(req, myip);
  if (!ip || !isValidIpForType(ip, type)) {
    return NextResponse.json({ error: `Invalid IP address for ${type} record` }, { status: 400 });
  }

  try {
    const existing = await listDnsRecords(
      { type, name: subdomain.name },
      zoneId
    );
    const record = existing.result?.find(
      (r) => r.name === hostname || r.name === subdomain.name
    );

    let changed = true;

    if (record) {
      if (record.content === ip) {
        changed = false;
      } else {
        await updateDnsRecord(record.id, { type, content: ip }, zoneId);
        await supabase
          .from("dns_records")
          .update({ content: ip, status: "ACTIVE" })
          .eq("cloudflare_id", record.id);
      }
    } else {
      const cfRecord = await createDnsRecord(
        { type, name: subdomain.name, content: ip, ttl: 1 },
        zoneId
      );
      if (cfRecord.result?.id) {
        await supabase.from("dns_records").insert({
          type,
          name: subdomain.name,
          content: ip,
          ttl: 1,
          proxied: false,
          status: "ACTIVE",
          cloudflare_id: cfRecord.result.id,
          subdomain_id: subdomain.id,
        });
      }
    }

    await logActivity({
      userId,
      subdomainId: subdomain.id,
      event: "DNS_UPDATED",
      description: `DDNS update for ${hostname} -> ${ip}`,
      metadata: { type, ip, hostname, changed },
      ip: req.headers.get("x-forwarded-for") ?? undefined,
      userAgent: req.headers.get("user-agent") ?? undefined,
    });

    return NextResponse.json({ status: changed ? "good" : "nochg", ip, hostname, type });
  } catch (err) {
    console.error("DDNS update error:", err);
    return NextResponse.json({ error: "911" }, { status: 500 });
  }
}
