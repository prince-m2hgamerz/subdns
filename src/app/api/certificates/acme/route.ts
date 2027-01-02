import { NextRequest, NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";
import { authorizeTokenScope, resolveAuthContext } from "@/lib/get-user-id";
import { getEffectiveUserPlan } from "@/lib/subscription";
import { applyRateLimit } from "@/lib/rate-limit";
import { rateLimitResponse } from "@/lib/limit-errors";
import { isAcmeEncryptionConfigured } from "@/lib/crypto-envelope";
import {
  requestAcmeCertificate,
  resolveAcmeDirectoryConfig,
  sanitizeCertificateForApi,
  type AcmeCertificateRow,
} from "@/lib/acme-service";
import { normalizeDnsName } from "@/lib/dns-validation";

export async function GET(req: NextRequest) {
  const auth = await resolveAuthContext(req);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const scope = await authorizeTokenScope(
    auth.context,
    { resource: "certificates", operation: "READ", collectionList: true },
    req,
  );
  if (!scope.allowed) {
    return NextResponse.json({ error: scope.error }, { status: scope.status });
  }

  const effective = await getEffectiveUserPlan(auth.context.userId);
  const { data, error } = await supabase
    .from("acme_certificates")
    .select(
      "id, user_id, subdomain_id, domain, zone_id, common_name, san_domains, environment, status, acme_order_url, challenge_records, certificate_pem, chain_pem, key_version, serial_number, fingerprint_sha256, issued_at, expires_at, last_error, retry_count, locked_until, created_at, updated_at, encrypted_private_key, key_iv, key_auth_tag",
    )
    .eq("user_id", auth.context.userId)
    .neq("status", "REVOKED")
    .order("created_at", { ascending: false });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const rows = (data as AcmeCertificateRow[] | null) ?? [];
  const filtered: AcmeCertificateRow[] = [];

  for (const row of rows) {
    if (auth.context.isUnrestricted) {
      filtered.push(row);
      continue;
    }
    const itemScope = await authorizeTokenScope(auth.context, {
      resource: "certificates",
      operation: "READ",
      zoneId: row.zone_id,
      domain: row.domain,
      hostname: normalizeDnsName(row.common_name).replace(/^\*\./, ""),
      wildcard: row.common_name.startsWith("*."),
    });
    if (itemScope.allowed) {
      filtered.push(row);
    }
  }

  let environment: "staging" | "production" = "staging";
  let configError: string | null = null;
  try {
    environment = resolveAcmeDirectoryConfig().environment;
  } catch (err) {
    configError = err instanceof Error ? err.message : "ACME configuration error";
  }

  return NextResponse.json({
    certificates: filtered.map(sanitizeCertificateForApi),
    total: filtered.length,
    limit: effective.plan.maxAcmeCertificates,
    allowed: effective.plan.allowAcme && effective.plan.maxAcmeCertificates > 0,
    plan: effective.plan.id,
    configured: isAcmeEncryptionConfigured() && !configError,
    configError,
    environment,
  });
}

export async function POST(req: NextRequest) {
  const auth = await resolveAuthContext(req);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const rl = await applyRateLimit(req, "acme-request", 10, 60, auth.context.userId);
  if (!rl.allowed) {
    return rateLimitResponse({
      service: "ACME TLS Certificates",
      item: "certificate order",
      retryAfterSeconds: rl.resetSeconds || 60,
      headers: rl.headers,
    });
  }

  let body: {
    subdomainId?: string;
    commonName?: string;
    sanDomains?: string[];
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const result = await requestAcmeCertificate(auth.context, body, req);
  if (!result.ok) {
    return NextResponse.json(
      result.payload ?? { error: result.error },
      { status: result.status },
    );
  }

  return NextResponse.json(
    { certificate: result.certificate },
    { status: result.status },
  );
}
