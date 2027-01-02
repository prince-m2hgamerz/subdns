import crypto from "crypto";
import dns from "node:dns/promises";
import * as acme from "acme-client";
import type { NextRequest } from "next/server";
import { supabase as defaultSupabase } from "@/lib/supabase";
import {
  createDnsRecord as cfCreateDnsRecord,
  deleteDnsRecord as cfDeleteDnsRecord,
} from "@/lib/cloudflare";
import {
  isCanonicalHostWithinBoundary,
  isValidCanonicalFqdn,
  normalizeDnsName,
} from "@/lib/dns-validation";
import {
  authorizeTokenScope,
  type AuthContext,
} from "@/lib/api-key-auth";
import { checkPlanFeature } from "@/lib/subscription";
import { buildPlanLimitPayload } from "@/lib/limit-errors";
import {
  decryptAcmeEnvelopeParts,
  encryptAcmeEnvelopeParts,
  isAcmeEncryptionConfigured,
} from "@/lib/crypto-envelope";
import { logActivity } from "@/lib/activity";
import { deliverWebhooks } from "@/lib/webhooks";

export type AcmeEnvironment = "staging" | "production";
export type AcmeCertificateStatus =
  | "PENDING_CHALLENGE"
  | "VERIFYING"
  | "ISSUED"
  | "RENEWING"
  | "EXPIRED"
  | "FAILED"
  | "REVOKED";

export interface AcmeChallengeRecordState {
  domain: string;
  recordName: string;
  relativeName: string;
  zoneId?: string | null;
  authorizationUrl: string;
  challengeUrl: string;
  keyAuthorization: string;
  txtRecordId?: string | null;
  cleanedUp: boolean;
}

export interface AcmeCertificateRow {
  id: string;
  user_id: string;
  subdomain_id: string | null;
  domain: string;
  zone_id: string | null;
  common_name: string;
  san_domains: string[];
  environment: AcmeEnvironment;
  status: AcmeCertificateStatus;
  acme_order_url: string | null;
  challenge_records: AcmeChallengeRecordState[];
  certificate_pem: string | null;
  chain_pem: string | null;
  encrypted_private_key: string | null;
  key_iv: string | null;
  key_auth_tag: string | null;
  key_version: number;
  serial_number: string | null;
  fingerprint_sha256: string | null;
  issued_at: string | null;
  expires_at: string | null;
  last_error: string | null;
  retry_count: number;
  locked_until: string | null;
  created_at: string;
  updated_at: string;
}

export interface SanitizedAcmeCertificate {
  id: string;
  subdomainId: string | null;
  domain: string;
  zoneId: string | null;
  commonName: string;
  sanDomains: string[];
  environment: AcmeEnvironment;
  status: AcmeCertificateStatus;
  hasCertificate: boolean;
  hasPrivateKey: boolean;
  serialNumber: string | null;
  fingerprintSha256: string | null;
  issuedAt: string | null;
  expiresAt: string | null;
  lastError: string | null;
  retryCount: number;
  challenges: Array<{
    domain: string;
    recordName: string;
    cleanedUp: boolean;
    provisioned: boolean;
  }>;
  createdAt: string;
  updatedAt: string;
}

export interface AcmeClientLike {
  getAccountUrl(): string;
  createAccount(data?: {
    termsOfServiceAgreed?: boolean;
    contact?: string[];
  }): Promise<unknown>;
  createOrder(data: {
    identifiers: Array<{ type: string; value: string }>;
  }): Promise<acme.Order>;
  getOrder(order: acme.Order): Promise<acme.Order>;
  getAuthorizations(order: acme.Order): Promise<acme.Authorization[]>;
  getChallengeKeyAuthorization(challenge: {
    type: string;
    url: string;
    token: string;
    status: string;
  }): Promise<string>;
  completeChallenge(challenge: {
    type: string;
    url: string;
    token: string;
    status: string;
  }): Promise<unknown>;
  waitForValidStatus<T>(item: T): Promise<T>;
  finalizeOrder(
    order: acme.Order,
    csr: Buffer | string,
  ): Promise<acme.Order>;
  getCertificate(order: acme.Order): Promise<string>;
  revokeCertificate?(cert: Buffer | string, data?: { reason?: number }): Promise<void>;
}

export interface AcmeServiceDeps {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase?: any;
  encryptionKeyOverride?: string;
  contactEmailOverride?: string;
  directoryUrlOverride?: string;
  cloudflareTokenOverride?: string;
  createDnsRecord?: typeof cfCreateDnsRecord;
  deleteDnsRecord?: typeof cfDeleteDnsRecord;
  checkTxtPropagation?: (fqdn: string, expectedValue: string) => Promise<boolean>;
  createAcmeClient?: (opts: {
    directoryUrl: string;
    accountKey: string;
    accountUrl?: string;
  }) => AcmeClientLike;
  generateAccountKey?: () => Promise<string>;
  generateCsr?: (domains: string[]) => Promise<{ privateKeyPem: string; csrPem: string }>;
  readCertMetadata?: (certPem: string) => {
    issuedAt: string;
    expiresAt: string;
    serialNumber: string | null;
    fingerprintSha256: string | null;
  };
  logActivity?: typeof logActivity;
  deliverWebhooks?: typeof deliverWebhooks;
  checkPlanFeature?: typeof checkPlanFeature;
  now?: () => Date;
}

const MAX_ADVANCE_RETRIES = 12;
const LOCK_DURATION_MS = 2 * 60 * 1000;
const RENEWAL_WINDOW_DAYS = 30;
const ACTIVE_STATUSES: AcmeCertificateStatus[] = [
  "PENDING_CHALLENGE",
  "VERIFYING",
  "RENEWING",
];

export function resolveAcmeDirectoryConfig(deps?: AcmeServiceDeps): {
  environment: AcmeEnvironment;
  directoryUrl: string;
  contactEmail: string;
} {
  const configured = (
    deps?.directoryUrlOverride ??
    process.env.ACME_DIRECTORY_URL ??
    ""
  ).trim();

  let directoryUrl: string;
  let environment: AcmeEnvironment;

  if (!configured || configured.toLowerCase() === "staging") {
    directoryUrl = acme.directory.letsencrypt.staging;
    environment = "staging";
  } else if (configured.toLowerCase() === "production") {
    directoryUrl = acme.directory.letsencrypt.production;
    environment = "production";
  } else {
    directoryUrl = configured;
    environment =
      configured.includes("staging") || configured.includes("pebble")
        ? "staging"
        : "production";
  }

  // Enforce restricted scoped Cloudflare API token for production Let's Encrypt issuance
  if (
    environment === "production" &&
    directoryUrl.includes("acme-v02.api.letsencrypt.org")
  ) {
    const cfToken = (
      deps?.cloudflareTokenOverride ??
      process.env.CLOUDFLARE_API_TOKEN ??
      ""
    ).trim();
    if (!cfToken) {
      throw new Error(
        "Production Let's Encrypt issuance is disabled until restricted CLOUDFLARE_API_TOKEN (Zone:DNS:Edit, Zone:Zone:Read) is configured. Set ACME_DIRECTORY_URL=staging for testing.",
      );
    }
  }

  const contactEmail = (
    deps?.contactEmailOverride ??
    process.env.ACME_CONTACT_EMAIL ??
    process.env.ADMIN_EMAIL ??
    "ssl@m2hio.in"
  ).trim();

  return { environment, directoryUrl, contactEmail };
}

export function sanitizeCertificateForApi(
  row: AcmeCertificateRow,
): SanitizedAcmeCertificate {
  const challenges = Array.isArray(row.challenge_records)
    ? row.challenge_records.map((c) => ({
        domain: c.domain,
        recordName: c.recordName,
        cleanedUp: Boolean(c.cleanedUp),
        provisioned: Boolean(c.txtRecordId),
      }))
    : [];

  return {
    id: row.id,
    subdomainId: row.subdomain_id,
    domain: row.domain,
    zoneId: row.zone_id,
    commonName: row.common_name,
    sanDomains: Array.isArray(row.san_domains) ? row.san_domains : [],
    environment: row.environment,
    status: row.status,
    hasCertificate: Boolean(row.certificate_pem),
    hasPrivateKey: Boolean(row.encrypted_private_key && row.key_iv && row.key_auth_tag),
    serialNumber: row.serial_number,
    fingerprintSha256: row.fingerprint_sha256,
    issuedAt: row.issued_at,
    expiresAt: row.expires_at,
    lastError: row.last_error,
    retryCount: row.retry_count ?? 0,
    challenges,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function defaultCheckTxtPropagation(
  fqdn: string,
  expectedValue: string,
): Promise<boolean> {
  try {
    const records = await dns.resolveTxt(fqdn);
    const flattened = records.map((chunks) => chunks.join(""));
    return flattened.includes(expectedValue);
  } catch {
    return false;
  }
}

function defaultReadCertMetadata(certPem: string): {
  issuedAt: string;
  expiresAt: string;
  serialNumber: string | null;
  fingerprintSha256: string | null;
} {
  try {
    const x509 = new crypto.X509Certificate(certPem);
    return {
      issuedAt: new Date(x509.validFrom).toISOString(),
      expiresAt: new Date(x509.validTo).toISOString(),
      serialNumber: x509.serialNumber || null,
      fingerprintSha256: x509.fingerprint256 || null,
    };
  } catch {
    const info = acme.crypto.readCertificateInfo(certPem);
    return {
      issuedAt: info.notBefore.toISOString(),
      expiresAt: info.notAfter.toISOString(),
      serialNumber: null,
      fingerprintSha256: null,
    };
  }
}

function createDefaultAcmeClient(opts: {
  directoryUrl: string;
  accountKey: string;
  accountUrl?: string;
}): AcmeClientLike {
  return new acme.Client({
    directoryUrl: opts.directoryUrl,
    accountKey: opts.accountKey,
    accountUrl: opts.accountUrl,
  });
}

async function defaultGenerateAccountKey(): Promise<string> {
  const buf = await acme.crypto.createPrivateKey();
  return buf.toString("utf8");
}

async function defaultGenerateCsr(
  domains: string[],
): Promise<{ privateKeyPem: string; csrPem: string }> {
  const [commonName, ...altNames] = domains;
  const [keyBuf, csrBuf] = await acme.crypto.createCsr({
    commonName,
    altNames,
  });
  return {
    privateKeyPem: keyBuf.toString("utf8"),
    csrPem: csrBuf.toString("utf8"),
  };
}

function splitFullchainPem(fullchain: string): {
  leafPem: string;
  chainPem: string;
} {
  const matches = fullchain.match(
    /-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g,
  );
  if (!matches || matches.length === 0) {
    return { leafPem: fullchain.trim(), chainPem: "" };
  }
  return {
    leafPem: matches[0].trim(),
    chainPem: matches.slice(1).join("\n").trim(),
  };
}

function toRelativeRecordName(fqdn: string, rootDomain: string): string {
  const cleanFqdn = normalizeDnsName(fqdn);
  const cleanRoot = normalizeDnsName(rootDomain);
  if (cleanFqdn.endsWith(`.${cleanRoot}`)) {
    return cleanFqdn.slice(0, -(cleanRoot.length + 1));
  }
  return cleanFqdn;
}

async function getOrCreateAcmeAccount(
  deps: AcmeServiceDeps,
  config: { environment: AcmeEnvironment; directoryUrl: string; contactEmail: string },
): Promise<{ client: AcmeClientLike; accountUrl: string }> {
  const sb = deps.supabase ?? defaultSupabase;
  const makeClient = deps.createAcmeClient ?? createDefaultAcmeClient;
  const genKey = deps.generateAccountKey ?? defaultGenerateAccountKey;

  const { data: existing } = await sb
    .from("acme_accounts")
    .select("*")
    .eq("environment", config.environment)
    .eq("directory_url", config.directoryUrl)
    .eq("email", config.contactEmail)
    .maybeSingle();

  const aad = `acme-account:${config.environment}:${config.contactEmail}`;

  if (existing) {
    const accountKey = decryptAcmeEnvelopeParts(
      {
        ciphertextB64: existing.encrypted_account_key,
        ivB64: existing.key_iv,
        authTagB64: existing.key_auth_tag,
        version: existing.key_version,
      },
      aad,
      deps.encryptionKeyOverride,
    );
    const client = makeClient({
      directoryUrl: config.directoryUrl,
      accountKey,
      accountUrl: existing.account_url || undefined,
    });
    return {
      client,
      accountUrl: existing.account_url || "",
    };
  }

  const accountKey = await genKey();
  const client = makeClient({
    directoryUrl: config.directoryUrl,
    accountKey,
  });

  await client.createAccount({
    termsOfServiceAgreed: true,
    contact: [`mailto:${config.contactEmail}`],
  });

  const accountUrl = client.getAccountUrl();
  const encrypted = encryptAcmeEnvelopeParts(
    accountKey,
    aad,
    deps.encryptionKeyOverride,
  );

  await sb.from("acme_accounts").insert({
    environment: config.environment,
    directory_url: config.directoryUrl,
    account_url: accountUrl || null,
    email: config.contactEmail,
    encrypted_account_key: encrypted.ciphertextB64,
    key_iv: encrypted.ivB64,
    key_auth_tag: encrypted.authTagB64,
    key_version: encrypted.version,
  });

  return { client, accountUrl };
}

export async function cleanupChallengeRecords(
  cert: Pick<AcmeCertificateRow, "id" | "zone_id" | "challenge_records">,
  deps: AcmeServiceDeps = {},
): Promise<AcmeChallengeRecordState[]> {
  const sb = deps.supabase ?? defaultSupabase;
  const delDns = deps.deleteDnsRecord ?? cfDeleteDnsRecord;
  const records = Array.isArray(cert.challenge_records)
    ? [...cert.challenge_records]
    : [];

  let changed = false;
  for (let i = 0; i < records.length; i++) {
    const rec = records[i];
    if (!rec.txtRecordId || rec.cleanedUp) continue;
    const effectiveZoneId = (rec.zoneId || cert.zone_id || "").trim();
    if (!effectiveZoneId) {
      console.error(
        `ACME TXT cleanup refused for certificate ${cert.id} record ${rec.txtRecordId}: root domain has no zone_id`,
      );
      continue;
    }
    try {
      await delDns(rec.txtRecordId, effectiveZoneId);
      records[i] = { ...rec, cleanedUp: true };
      changed = true;
    } catch (err) {
      console.error(
        `ACME TXT cleanup failed for certificate ${cert.id} record ${rec.txtRecordId}:`,
        err instanceof Error ? err.message : "Unknown error",
      );
    }
  }

  if (changed) {
    await sb
      .from("acme_certificates")
      .update({
        challenge_records: records,
        updated_at: (deps.now?.() ?? new Date()).toISOString(),
      })
      .eq("id", cert.id);
  }

  return records;
}

async function prepareOrderAndTxtRecords(params: {
  certId: string;
  domains: string[];
  rootDomain: string;
  zoneId: string | null;
  client: AcmeClientLike;
  deps: AcmeServiceDeps;
}): Promise<{
  orderUrl: string;
  challengeRecords: AcmeChallengeRecordState[];
}> {
  const { domains, rootDomain, zoneId, client, deps } = params;
  const cleanZoneId = typeof zoneId === "string" ? zoneId.trim() : "";
  if (!cleanZoneId) {
    throw new Error(
      `Cloudflare zone_id is not configured for domain "${rootDomain}". ACME DNS-01 operations are disabled.`,
    );
  }
  const createDns = deps.createDnsRecord ?? cfCreateDnsRecord;
  const delDns = deps.deleteDnsRecord ?? cfDeleteDnsRecord;

  const order = await client.createOrder({
    identifiers: domains.map((d) => ({ type: "dns", value: d })),
  });
  const authzs = await client.getAuthorizations(order);
  const challengeRecords: AcmeChallengeRecordState[] = [];

  try {
    for (const authz of authzs) {
      const dnsChallenge = authz.challenges.find((c) => c.type === "dns-01");
      if (!dnsChallenge) {
        throw new Error(
          `ACME server did not offer DNS-01 challenge for ${authz.identifier.value}`,
        );
      }

      const keyAuthorization =
        await client.getChallengeKeyAuthorization(dnsChallenge);
      const cleanDomain = normalizeDnsName(authz.identifier.value).replace(
        /^\*\./,
        "",
      );
      const recordName = `_acme-challenge.${cleanDomain}`;
      const relativeName = toRelativeRecordName(recordName, rootDomain);

      const cfRes = await createDns(
        {
          type: "TXT",
          name: relativeName,
          content: keyAuthorization,
          ttl: 60,
          proxied: false,
        },
        cleanZoneId,
      );

      const txtRecordId = cfRes?.result?.id || null;
      if (!txtRecordId) {
        throw new Error(`Failed to provision Cloudflare TXT record for ${recordName}`);
      }

      challengeRecords.push({
        domain: authz.identifier.value,
        recordName,
        relativeName,
        zoneId,
        authorizationUrl: authz.url,
        challengeUrl: dnsChallenge.url,
        keyAuthorization,
        txtRecordId,
        cleanedUp: false,
      });
    }

    return { orderUrl: order.url, challengeRecords };
  } catch (err) {
    // Roll back only the TXT records created in this failed attempt
    for (const rec of challengeRecords) {
      if (rec.txtRecordId && !rec.cleanedUp) {
        try {
          await delDns(rec.txtRecordId, rec.zoneId || zoneId || undefined);
        } catch {
          // Best-effort rollback of this order's challenge record only
        }
      }
    }
    throw err;
  }
}

export async function requestAcmeCertificate(
  authContext: AuthContext,
  input: {
    subdomainId?: string;
    commonName?: string;
    sanDomains?: string[];
  },
  req?: NextRequest,
  deps: AcmeServiceDeps = {},
): Promise<
  | { ok: true; status: 202; certificate: SanitizedAcmeCertificate }
  | { ok: false; status: number; error: string; payload?: Record<string, unknown> }
> {
  const sb = deps.supabase ?? defaultSupabase;
  const planCheckFn = deps.checkPlanFeature ?? checkPlanFeature;
  const logFn = deps.logActivity ?? logActivity;

  if (!isAcmeEncryptionConfigured(deps.encryptionKeyOverride)) {
    return {
      ok: false,
      status: 503,
      error: "ACME certificate automation is unavailable: ACME_ENCRYPTION_KEY is not configured.",
    };
  }

  let config: { environment: AcmeEnvironment; directoryUrl: string; contactEmail: string };
  try {
    config = resolveAcmeDirectoryConfig(deps);
  } catch (err) {
    return {
      ok: false,
      status: 503,
      error: err instanceof Error ? err.message : "ACME configuration error",
    };
  }

  const gate = await planCheckFn(authContext.userId, "acme");
  if (!gate.ok) {
    return {
      ok: false,
      status: 403,
      error: gate.error || "ACME certificates require Silver or Gold plan.",
      payload: {
        error: gate.error,
        code: gate.code,
        resource: gate.resource,
        item: gate.item,
        service: gate.service,
        upgradeUrl: gate.upgradeUrl,
      },
    };
  }

  // Resolve target subdomain
  const requestedCnRaw = normalizeDnsName(input.commonName || "");
  let subdomain: {
    id: string;
    name: string;
    domain: string;
    full_domain: string;
    user_id: string;
    status?: string;
  } | null = null;

  if (input.subdomainId) {
    const { data } = await sb
      .from("subdomains")
      .select("id, name, domain, full_domain, user_id, status")
      .eq("id", input.subdomainId)
      .maybeSingle();
    if (!data || data.user_id !== authContext.userId) {
      return { ok: false, status: 404, error: "Subdomain not found" };
    }
    subdomain = data;
  } else if (requestedCnRaw) {
    const strippedCn = requestedCnRaw.replace(/^\*\./, "");
    const { data: candidates } = await sb
      .from("subdomains")
      .select("id, name, domain, full_domain, user_id, status")
      .eq("user_id", authContext.userId);
    const list = Array.isArray(candidates) ? candidates : [];
    // Pick longest matching owned full_domain boundary
    const matches = list
      .filter((s) =>
        isCanonicalHostWithinBoundary(strippedCn, s.full_domain, {
          allowExact: true,
          allowChildren: true,
        }),
      )
      .sort((a, b) => b.full_domain.length - a.full_domain.length);
    subdomain = matches[0] || null;
  }

  if (!subdomain) {
    return {
      ok: false,
      status: 404,
      error: "No owned subdomain matches the requested certificate domain.",
    };
  }

  if (subdomain.status === "SUSPENDED") {
    return {
      ok: false,
      status: 403,
      error: "This subdomain is suspended. ACME certificate issuance is disabled until restored by an administrator.",
    };
  }

  const commonName = requestedCnRaw || normalizeDnsName(subdomain.full_domain);
  const allRequested = [
    commonName,
    ...(Array.isArray(input.sanDomains) ? input.sanDomains.map(normalizeDnsName) : []),
  ].filter(Boolean);
  const uniqueDomains = Array.from(new Set(allRequested));

  if (uniqueDomains.length === 0 || uniqueDomains.length > 20) {
    return {
      ok: false,
      status: 400,
      error: "Certificate must cover between 1 and 20 valid domain names.",
    };
  }

  const { data: rootDomain } = await sb
    .from("root_domains")
    .select("zone_id")
    .eq("domain", subdomain.domain)
    .maybeSingle();
  const zoneId = typeof rootDomain?.zone_id === "string" && rootDomain.zone_id.trim()
    ? rootDomain.zone_id.trim()
    : null;
  if (!zoneId) {
    return {
      ok: false,
      status: 422,
      error: `Cloudflare zone_id is not configured for domain "${subdomain.domain}". ACME DNS-01 operations are disabled until configured.`,
    };
  }

  for (const targetDomain of uniqueDomains) {
    if (!isValidCanonicalFqdn(targetDomain, { allowWildcard: true })) {
      return {
        ok: false,
        status: 400,
        error: `Invalid certificate domain "${targetDomain}".`,
      };
    }

    const isWildcard = targetDomain.startsWith("*.");
    const strippedHost = isWildcard ? targetDomain.slice(2) : targetDomain;

    if (
      strippedHost === normalizeDnsName(subdomain.domain) ||
      !isCanonicalHostWithinBoundary(strippedHost, subdomain.full_domain, {
        allowExact: true,
        allowChildren: true,
      })
    ) {
      return {
        ok: false,
        status: 403,
        error: `Certificate domain "${targetDomain}" is outside owned subdomain "${subdomain.full_domain}".`,
      };
    }

    const scopeCheck = await authorizeTokenScope(
      authContext,
      {
        resource: "certificates",
        operation: "CREATE",
        zoneId,
        domain: subdomain.domain,
        hostname: strippedHost,
        recordType: "TXT",
        wildcard: isWildcard,
      },
      req,
    );
    if (!scopeCheck.allowed) {
      return { ok: false, status: scopeCheck.status, error: scopeCheck.error };
    }
  }

  // Enforce plan certificate quota (count non-REVOKED / non-EXPIRED / non-FAILED active+issued certs)
  const { count } = await sb
    .from("acme_certificates")
    .select("*", { count: "exact", head: true })
    .eq("user_id", authContext.userId)
    .in("status", ["PENDING_CHALLENGE", "VERIFYING", "ISSUED", "RENEWING"]);

  if (typeof count === "number" && count >= gate.plan.maxAcmeCertificates) {
    const payload = buildPlanLimitPayload({
      resource: "ACME TLS Certificates",
      item: "certificate",
      service: "ACME DNS-01 SSL",
      current: count,
      limit: gate.plan.maxAcmeCertificates,
      planName: gate.plan.name,
    });
    return {
      ok: false,
      status: 429,
      error: payload.error,
      payload,
    };
  }

  // Prevent duplicate active orders or already-issued active certificates for the same CN
  const { data: existingActive } = await sb
    .from("acme_certificates")
    .select("*")
    .eq("user_id", authContext.userId)
    .eq("environment", config.environment)
    .in("status", ["PENDING_CHALLENGE", "VERIFYING", "RENEWING", "ISSUED"]);

  const duplicate = (Array.isArray(existingActive) ? existingActive : []).find(
    (c: AcmeCertificateRow) => normalizeDnsName(c.common_name) === commonName,
  );
  if (duplicate) {
    return {
      ok: false,
      status: 409,
      error:
        duplicate.status === "ISSUED"
          ? `An active certificate already exists for ${commonName}. Use renew instead.`
          : `An active ACME order (${duplicate.status}) is already in progress for ${commonName}.`,
      payload: {
        error:
          duplicate.status === "ISSUED"
            ? `An active certificate already exists for ${commonName}.`
            : `An active ACME order is already in progress for ${commonName}.`,
        certificate: sanitizeCertificateForApi(duplicate),
      },
    };
  }

  const nowIso = (deps.now?.() ?? new Date()).toISOString();
  const { client } = await getOrCreateAcmeAccount(deps, config);

  const certId = crypto.randomUUID();
  const { data: inserted, error: insertErr } = await sb
    .from("acme_certificates")
    .insert({
      id: certId,
      user_id: authContext.userId,
      subdomain_id: subdomain.id,
      domain: subdomain.domain,
      zone_id: zoneId,
      common_name: commonName,
      san_domains: uniqueDomains,
      environment: config.environment,
      status: "PENDING_CHALLENGE",
      challenge_records: [],
      key_version: 1,
      retry_count: 0,
      created_at: nowIso,
      updated_at: nowIso,
    })
    .select("*")
    .single();

  if (insertErr || !inserted) {
    const isConflict = insertErr?.code === "23505";
    return {
      ok: false,
      status: isConflict ? 409 : 500,
      error: isConflict
        ? `Another issuance order is already active for ${commonName}.`
        : insertErr?.message || "Failed to initialize certificate order",
    };
  }

  try {
    const { orderUrl, challengeRecords } = await prepareOrderAndTxtRecords({
      certId,
      domains: uniqueDomains,
      rootDomain: subdomain.domain,
      zoneId,
      client,
      deps,
    });

    const { data: updated, error: updErr } = await sb
      .from("acme_certificates")
      .update({
        acme_order_url: orderUrl,
        challenge_records: challengeRecords,
        updated_at: (deps.now?.() ?? new Date()).toISOString(),
      })
      .eq("id", certId)
      .select("*")
      .single();

    if (updErr || !updated) {
      await cleanupChallengeRecords({ id: certId, zone_id: zoneId, challenge_records: challengeRecords }, deps);
      return { ok: false, status: 500, error: updErr?.message || "Failed to save challenge state" };
    }

    await logFn({
      userId: authContext.userId,
      subdomainId: subdomain.id,
      type: "ACME_CERT_REQUESTED",
      description: `Requested ${config.environment} ACME certificate for ${commonName}`,
      metadata: {
        certificateId: certId,
        commonName,
        sanDomains: uniqueDomains,
        environment: config.environment,
      },
      ip: req?.headers.get("x-forwarded-for") ?? undefined,
      userAgent: req?.headers.get("user-agent") ?? undefined,
    });

    return {
      ok: true,
      status: 202,
      certificate: sanitizeCertificateForApi(updated as AcmeCertificateRow),
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "ACME order creation failed";
    await sb
      .from("acme_certificates")
      .update({
        status: "FAILED",
        last_error: msg,
        updated_at: (deps.now?.() ?? new Date()).toISOString(),
      })
      .eq("id", certId);

    return { ok: false, status: 502, error: msg };
  }
}

export async function advanceCertificateOrder(
  certId: string,
  authContext: AuthContext | null,
  req?: NextRequest,
  deps: AcmeServiceDeps = {},
): Promise<
  | { ok: true; certificate: SanitizedAcmeCertificate; propagated: boolean; message: string }
  | { ok: false; status: number; error: string; certificate?: SanitizedAcmeCertificate }
> {
  const sb = deps.supabase ?? defaultSupabase;
  const checkTxt = deps.checkTxtPropagation ?? defaultCheckTxtPropagation;
  const genCsr = deps.generateCsr ?? defaultGenerateCsr;
  const readMeta = deps.readCertMetadata ?? defaultReadCertMetadata;
  const logFn = deps.logActivity ?? logActivity;
  const webhookFn = deps.deliverWebhooks ?? deliverWebhooks;
  const nowDate = deps.now?.() ?? new Date();
  const nowIso = nowDate.toISOString();

  if (!isAcmeEncryptionConfigured(deps.encryptionKeyOverride)) {
    return {
      ok: false,
      status: 503,
      error: "ACME_ENCRYPTION_KEY is not configured.",
    };
  }

  let certQuery = sb.from("acme_certificates").select("*").eq("id", certId);
  if (authContext) {
    certQuery = certQuery.eq("user_id", authContext.userId);
  }
  const { data: certRow } = await certQuery.maybeSingle();
  if (!certRow) {
    return { ok: false, status: 404, error: "Certificate not found" };
  }

  const cert = certRow as AcmeCertificateRow;
  if (cert.subdomain_id) {
    const { data: subStatus } = await sb
      .from("subdomains")
      .select("status")
      .eq("id", cert.subdomain_id)
      .maybeSingle();
    if (subStatus?.status === "SUSPENDED") {
      await cleanupChallengeRecords(cert, deps);
      await sb
        .from("acme_certificates")
        .update({
          status: "FAILED",
          last_error: "Subdomain is suspended; ACME verification blocked.",
          locked_until: null,
          updated_at: nowIso,
        })
        .eq("id", cert.id);
      return {
        ok: false,
        status: 403,
        error: "This subdomain is suspended. ACME verification is disabled until restored by an administrator.",
      };
    }
  }
  if (authContext) {
    const scopeCheck = await authorizeTokenScope(
      authContext,
      {
        resource: "certificates",
        operation: "UPDATE",
        zoneId: cert.zone_id,
        domain: cert.domain,
        hostname: normalizeDnsName(cert.common_name).replace(/^\*\./, ""),
        recordType: "TXT",
        wildcard: cert.common_name.startsWith("*."),
      },
      req,
    );
    if (!scopeCheck.allowed) {
      return { ok: false, status: scopeCheck.status, error: scopeCheck.error };
    }
  }

  if (cert.status === "ISSUED") {
    return {
      ok: true,
      certificate: sanitizeCertificateForApi(cert),
      propagated: true,
      message: "Certificate is already issued.",
    };
  }
  if (!ACTIVE_STATUSES.includes(cert.status)) {
    return {
      ok: false,
      status: 409,
      error: `Certificate is in ${cert.status} state and cannot be advanced without retry/renew.`,
      certificate: sanitizeCertificateForApi(cert),
    };
  }

  // Concurrency guard: reject if another worker holds an active lock
  if (cert.locked_until && new Date(cert.locked_until).getTime() > nowDate.getTime()) {
    return {
      ok: false,
      status: 409,
      error: "Certificate order is currently locked by another worker. Try again shortly.",
      certificate: sanitizeCertificateForApi(cert),
    };
  }

  const lockExpiryIso = new Date(nowDate.getTime() + LOCK_DURATION_MS).toISOString();
  await sb
    .from("acme_certificates")
    .update({ locked_until: lockExpiryIso, updated_at: nowIso })
    .eq("id", cert.id);

  const isRenewal = Boolean(cert.issued_at || cert.status === "RENEWING");

  try {
    const challenges = Array.isArray(cert.challenge_records)
      ? cert.challenge_records
      : [];

    if (challenges.length === 0 || !cert.acme_order_url) {
      throw new Error("Certificate order has no DNS-01 challenge metadata.");
    }

    for (const ch of challenges) {
      const ok = await checkTxt(ch.recordName, ch.keyAuthorization);
      if (!ok) {
        const nextRetries = (cert.retry_count ?? 0) + 1;
        if (nextRetries >= MAX_ADVANCE_RETRIES) {
          await cleanupChallengeRecords(cert, deps);
          const { data: failedRow } = await sb
            .from("acme_certificates")
            .update({
              status: "FAILED",
              retry_count: nextRetries,
              last_error: `DNS-01 TXT propagation check failed for ${ch.recordName} after ${nextRetries} attempts.`,
              locked_until: null,
              updated_at: (deps.now?.() ?? new Date()).toISOString(),
            })
            .eq("id", cert.id)
            .select("*")
            .single();

          await logFn({
            userId: cert.user_id,
            subdomainId: cert.subdomain_id ?? undefined,
            type: "ACME_CERT_FAILED",
            description: `ACME DNS-01 propagation timed out for ${cert.common_name}`,
            metadata: { certificateId: cert.id, recordName: ch.recordName },
          });
          await webhookFn(cert.user_id, "ssl.failed", {
            certificateId: cert.id,
            commonName: cert.common_name,
            error: "DNS-01 TXT propagation timed out",
          });

          return {
            ok: false,
            status: 504,
            error: `DNS-01 TXT propagation timed out for ${ch.recordName}.`,
            certificate: sanitizeCertificateForApi((failedRow || cert) as AcmeCertificateRow),
          };
        }

        const { data: pendingRow } = await sb
          .from("acme_certificates")
          .update({
            retry_count: nextRetries,
            locked_until: null,
            updated_at: (deps.now?.() ?? new Date()).toISOString(),
          })
          .eq("id", cert.id)
          .select("*")
          .single();

        return {
          ok: true,
          certificate: sanitizeCertificateForApi((pendingRow || cert) as AcmeCertificateRow),
          propagated: false,
          message: `Waiting for DNS-01 TXT propagation on ${ch.recordName}.`,
        };
      }
    }

    await sb
      .from("acme_certificates")
      .update({
        status: "VERIFYING",
        updated_at: (deps.now?.() ?? new Date()).toISOString(),
      })
      .eq("id", cert.id);

    const config = resolveAcmeDirectoryConfig({
      ...deps,
      directoryUrlOverride:
        deps.directoryUrlOverride ??
        (cert.environment === "production" ? "production" : "staging"),
    });
    const { client } = await getOrCreateAcmeAccount(deps, config);

    const orderStub = {
      url: cert.acme_order_url,
      status: "pending",
      identifiers: cert.san_domains.map((d) => ({ type: "dns", value: d })),
      authorizations: challenges.map((c) => c.authorizationUrl),
      finalize: "",
    } as acme.Order;

    const order = await client.getOrder(orderStub);
    const authzs = await client.getAuthorizations(order);

    for (const authz of authzs) {
      const ch = authz.challenges.find((c) => c.type === "dns-01");
      if (!ch) {
        throw new Error(`Missing dns-01 challenge for ${authz.identifier.value}`);
      }
      if (ch.status !== "valid") {
        await client.completeChallenge(ch);
        await client.waitForValidStatus(ch);
      }
    }

    const domains = cert.san_domains.length > 0 ? cert.san_domains : [cert.common_name];
    const { privateKeyPem, csrPem } = await genCsr(domains);
    const finalized = await client.finalizeOrder(order, csrPem);
    const validOrder = await client.waitForValidStatus(finalized);
    const fullchainPem = await client.getCertificate(validOrder);
    const { leafPem, chainPem } = splitFullchainPem(fullchainPem);
    const meta = readMeta(leafPem);

    const encryptedKey = encryptAcmeEnvelopeParts(
      privateKeyPem,
      `acme-cert:${cert.user_id}:${cert.id}`,
      deps.encryptionKeyOverride,
    );

    const { data: issuedRow } = await sb
      .from("acme_certificates")
      .update({
        status: "ISSUED",
        certificate_pem: leafPem,
        chain_pem: chainPem,
        encrypted_private_key: encryptedKey.ciphertextB64,
        key_iv: encryptedKey.ivB64,
        key_auth_tag: encryptedKey.authTagB64,
        key_version: encryptedKey.version,
        serial_number: meta.serialNumber,
        fingerprint_sha256: meta.fingerprintSha256,
        issued_at: meta.issuedAt,
        expires_at: meta.expiresAt,
        last_error: null,
        locked_until: null,
        updated_at: (deps.now?.() ?? new Date()).toISOString(),
      })
      .eq("id", cert.id)
      .select("*")
      .single();

    const cleanedRecords = await cleanupChallengeRecords(cert, deps);

    await logFn({
      userId: cert.user_id,
      subdomainId: cert.subdomain_id ?? undefined,
      type: isRenewal ? "ACME_CERT_RENEWED" : "ACME_CERT_ISSUED",
      description: `${isRenewal ? "Renewed" : "Issued"} ACME certificate for ${cert.common_name}`,
      metadata: {
        certificateId: cert.id,
        commonName: cert.common_name,
        expiresAt: meta.expiresAt,
        environment: cert.environment,
      },
    });

    await webhookFn(cert.user_id, isRenewal ? "ssl.renewed" : "ssl.issued", {
      certificateId: cert.id,
      commonName: cert.common_name,
      sanDomains: domains,
      expiresAt: meta.expiresAt,
      environment: cert.environment,
    });

    const finalCert = {
      ...(issuedRow || {
        ...cert,
        status: "ISSUED",
        certificate_pem: leafPem,
        chain_pem: chainPem,
        issued_at: meta.issuedAt,
        expires_at: meta.expiresAt,
      }),
      challenge_records: cleanedRecords,
    } as AcmeCertificateRow;

    return {
      ok: true,
      certificate: sanitizeCertificateForApi(finalCert),
      propagated: true,
      message: isRenewal ? "Certificate renewed successfully." : "Certificate issued successfully.",
    };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : "ACME validation failed";
    await cleanupChallengeRecords(cert, deps);

    const { data: failedRow } = await sb
      .from("acme_certificates")
      .update({
        status: "FAILED",
        last_error: errMsg,
        retry_count: (cert.retry_count ?? 0) + 1,
        locked_until: null,
        updated_at: (deps.now?.() ?? new Date()).toISOString(),
      })
      .eq("id", cert.id)
      .select("*")
      .single();

    await logFn({
      userId: cert.user_id,
      subdomainId: cert.subdomain_id ?? undefined,
      type: "ACME_CERT_FAILED",
      description: `ACME issuance failed for ${cert.common_name}: ${errMsg}`,
      metadata: { certificateId: cert.id, commonName: cert.common_name, error: errMsg },
    });

    await webhookFn(cert.user_id, "ssl.failed", {
      certificateId: cert.id,
      commonName: cert.common_name,
      error: errMsg,
    });

    return {
      ok: false,
      status: 502,
      error: errMsg,
      certificate: sanitizeCertificateForApi((failedRow || cert) as AcmeCertificateRow),
    };
  }
}

export async function renewOrRetryCertificate(
  certId: string,
  authContext: AuthContext | null,
  action: "renew" | "retry",
  req?: NextRequest,
  deps: AcmeServiceDeps = {},
): Promise<
  | { ok: true; status: number; certificate: SanitizedAcmeCertificate; message: string }
  | { ok: false; status: number; error: string }
> {
  const sb = deps.supabase ?? defaultSupabase;
  const planCheckFn = deps.checkPlanFeature ?? checkPlanFeature;

  if (!isAcmeEncryptionConfigured(deps.encryptionKeyOverride)) {
    return { ok: false, status: 503, error: "ACME_ENCRYPTION_KEY is not configured." };
  }

  let query = sb.from("acme_certificates").select("*").eq("id", certId);
  if (authContext) {
    query = query.eq("user_id", authContext.userId);
  }
  const { data: certRow } = await query.maybeSingle();
  if (!certRow) {
    return { ok: false, status: 404, error: "Certificate not found" };
  }

  const cert = certRow as AcmeCertificateRow;
  if (cert.subdomain_id) {
    const { data: subStatus } = await sb
      .from("subdomains")
      .select("status")
      .eq("id", cert.subdomain_id)
      .maybeSingle();
    if (subStatus?.status === "SUSPENDED") {
      return {
        ok: false,
        status: 403,
        error: "This subdomain is suspended. ACME certificate renewal and retries are disabled until restored by an administrator.",
      };
    }
  }
  if (authContext) {
    const scopeCheck = await authorizeTokenScope(
      authContext,
      {
        resource: "certificates",
        operation: "UPDATE",
        zoneId: cert.zone_id,
        domain: cert.domain,
        hostname: normalizeDnsName(cert.common_name).replace(/^\*\./, ""),
        recordType: "TXT",
        wildcard: cert.common_name.startsWith("*."),
      },
      req,
    );
    if (!scopeCheck.allowed) {
      return { ok: false, status: scopeCheck.status, error: scopeCheck.error };
    }
  }

  const gate = await planCheckFn(cert.user_id, "acme");
  if (!gate.ok) {
    return { ok: false, status: 403, error: gate.error || "Active Silver or Gold plan required." };
  }

  let effectiveZoneId = typeof cert.zone_id === "string" ? cert.zone_id.trim() : "";
  if (!effectiveZoneId) {
    const { data: rootDomain } = await sb
      .from("root_domains")
      .select("zone_id")
      .eq("domain", cert.domain)
      .maybeSingle();
    effectiveZoneId = typeof rootDomain?.zone_id === "string" ? rootDomain.zone_id.trim() : "";
  }
  if (!effectiveZoneId) {
    return {
      ok: false,
      status: 422,
      error: `Cloudflare zone_id is not configured for domain "${cert.domain}". ACME DNS-01 operations are disabled until configured.`,
    };
  }

  if (action === "retry" && cert.status === "PENDING_CHALLENGE" && cert.acme_order_url) {
    const advanced = await advanceCertificateOrder(cert.id, authContext, req, deps);
    if (!advanced.ok) {
      return { ok: false, status: advanced.status, error: advanced.error };
    }
    return {
      ok: true,
      status: advanced.propagated ? 200 : 202,
      certificate: advanced.certificate,
      message: advanced.message,
    };
  }

  const config = resolveAcmeDirectoryConfig({
    ...deps,
    directoryUrlOverride:
      deps.directoryUrlOverride ??
      (cert.environment === "production" ? "production" : "staging"),
  });

  await cleanupChallengeRecords(cert, deps);
  const { client } = await getOrCreateAcmeAccount(deps, config);
  const domains = cert.san_domains.length > 0 ? cert.san_domains : [cert.common_name];

  const { orderUrl, challengeRecords } = await prepareOrderAndTxtRecords({
    certId: cert.id,
    domains,
    rootDomain: cert.domain,
    zoneId: cert.zone_id,
    client,
    deps,
  });

  const nextStatus: AcmeCertificateStatus =
    action === "renew" || cert.issued_at ? "RENEWING" : "PENDING_CHALLENGE";

  const { data: updated, error: updErr } = await sb
    .from("acme_certificates")
    .update({
      status: nextStatus,
      acme_order_url: orderUrl,
      challenge_records: challengeRecords,
      last_error: null,
      retry_count: 0,
      locked_until: null,
      updated_at: (deps.now?.() ?? new Date()).toISOString(),
    })
    .eq("id", cert.id)
    .select("*")
    .single();

  if (updErr || !updated) {
    await cleanupChallengeRecords(
      { id: cert.id, zone_id: cert.zone_id, challenge_records: challengeRecords },
      deps,
    );
    return { ok: false, status: 500, error: updErr?.message || "Failed to update certificate order" };
  }

  return {
    ok: true,
    status: 202,
    certificate: sanitizeCertificateForApi(updated as AcmeCertificateRow),
    message:
      action === "renew"
        ? "Renewal order created and DNS-01 TXT challenge provisioned."
        : "Retry order created and DNS-01 TXT challenge provisioned.",
  };
}

export async function getCertificateDownload(
  certId: string,
  authContext: AuthContext,
  format: "fullchain" | "cert" | "chain" | "private_key",
  req?: NextRequest,
  deps: AcmeServiceDeps = {},
): Promise<
  | { ok: true; filename: string; content: string; contentType: string }
  | { ok: false; status: number; error: string }
> {
  const sb = deps.supabase ?? defaultSupabase;
  const logFn = deps.logActivity ?? logActivity;

  const { data: certRow } = await sb
    .from("acme_certificates")
    .select("*")
    .eq("id", certId)
    .eq("user_id", authContext.userId)
    .maybeSingle();

  if (!certRow) {
    return { ok: false, status: 404, error: "Certificate not found" };
  }

  const cert = certRow as AcmeCertificateRow;
  const isPrivateKey = format === "private_key";

  const scopeCheck = await authorizeTokenScope(
    authContext,
    {
      resource: "certificates",
      operation: "READ",
      zoneId: cert.zone_id,
      domain: cert.domain,
      hostname: normalizeDnsName(cert.common_name).replace(/^\*\./, ""),
      wildcard: cert.common_name.startsWith("*."),
      privateKeyDownload: isPrivateKey,
    },
    req,
  );
  if (!scopeCheck.allowed) {
    return { ok: false, status: scopeCheck.status, error: scopeCheck.error };
  }

  const safeSlug = cert.common_name.replace(/^\*\./, "wildcard-").replace(/[^a-z0-9.-]/gi, "_");

  if (isPrivateKey) {
    if (!cert.encrypted_private_key || !cert.key_iv || !cert.key_auth_tag) {
      return { ok: false, status: 404, error: "Private key is not available for this certificate." };
    }
    const pem = decryptAcmeEnvelopeParts(
      {
        ciphertextB64: cert.encrypted_private_key,
        ivB64: cert.key_iv,
        authTagB64: cert.key_auth_tag,
        version: cert.key_version,
      },
      `acme-cert:${cert.user_id}:${cert.id}`,
      deps.encryptionKeyOverride,
    );

    await logFn({
      userId: authContext.userId,
      subdomainId: cert.subdomain_id ?? undefined,
      type: "ACME_PRIVATE_KEY_DOWNLOADED",
      description: `Downloaded private key for ${cert.common_name}`,
      metadata: { certificateId: cert.id, commonName: cert.common_name },
      ip: req?.headers.get("x-forwarded-for") ?? undefined,
      userAgent: req?.headers.get("user-agent") ?? undefined,
    });

    return {
      ok: true,
      filename: `${safeSlug}.key`,
      content: pem,
      contentType: "application/x-pem-file",
    };
  }

  if (!cert.certificate_pem) {
    return { ok: false, status: 409, error: "Certificate has not been issued yet." };
  }

  if (format === "cert") {
    return {
      ok: true,
      filename: `${safeSlug}.crt`,
      content: cert.certificate_pem,
      contentType: "application/x-pem-file",
    };
  }
  if (format === "chain") {
    return {
      ok: true,
      filename: `${safeSlug}.chain.pem`,
      content: cert.chain_pem || "",
      contentType: "application/x-pem-file",
    };
  }

  const fullchain = cert.chain_pem
    ? `${cert.certificate_pem.trim()}\n${cert.chain_pem.trim()}\n`
    : `${cert.certificate_pem.trim()}\n`;

  return {
    ok: true,
    filename: `${safeSlug}.fullchain.pem`,
    content: fullchain,
    contentType: "application/x-pem-file",
  };
}

export async function revokeOrDeleteAcmeCertificate(
  certId: string,
  authContext: AuthContext,
  req?: NextRequest,
  deps: AcmeServiceDeps = {},
): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  const sb = deps.supabase ?? defaultSupabase;

  const { data: certRow } = await sb
    .from("acme_certificates")
    .select("*")
    .eq("id", certId)
    .eq("user_id", authContext.userId)
    .maybeSingle();

  if (!certRow) {
    return { ok: false, status: 404, error: "Certificate not found" };
  }

  const cert = certRow as AcmeCertificateRow;
  const scopeCheck = await authorizeTokenScope(
    authContext,
    {
      resource: "certificates",
      operation: "DELETE",
      zoneId: cert.zone_id,
      domain: cert.domain,
      hostname: normalizeDnsName(cert.common_name).replace(/^\*\./, ""),
      recordType: "TXT",
      wildcard: cert.common_name.startsWith("*."),
    },
    req,
  );
  if (!scopeCheck.allowed) {
    return { ok: false, status: scopeCheck.status, error: scopeCheck.error };
  }

  // Safely clean up ONLY this order's TXT challenge records
  await cleanupChallengeRecords(cert, deps);

  await sb
    .from("acme_certificates")
    .update({
      status: "REVOKED",
      locked_until: null,
      updated_at: (deps.now?.() ?? new Date()).toISOString(),
    })
    .eq("id", cert.id)
    .eq("user_id", authContext.userId);

  return { ok: true };
}

export async function runCertificateRenewalSweep(
  deps: AcmeServiceDeps = {},
): Promise<{
  expiredMarked: number;
  pendingAdvanced: number;
  renewalsStarted: number;
  errors: number;
}> {
  const sb = deps.supabase ?? defaultSupabase;
  const now = deps.now?.() ?? new Date();
  const nowIso = now.toISOString();
  const renewThresholdIso = new Date(
    now.getTime() + RENEWAL_WINDOW_DAYS * 24 * 60 * 60 * 1000,
  ).toISOString();

  let expiredMarked = 0;
  let pendingAdvanced = 0;
  let renewalsStarted = 0;
  let errors = 0;

  // 1. Mark expired certificates
  const { data: expiredRows } = await sb
    .from("acme_certificates")
    .select("id")
    .eq("status", "ISSUED")
    .lt("expires_at", nowIso);

  if (Array.isArray(expiredRows) && expiredRows.length > 0) {
    for (const row of expiredRows) {
      await sb
        .from("acme_certificates")
        .update({ status: "EXPIRED", updated_at: nowIso })
        .eq("id", row.id);
      expiredMarked += 1;
    }
  }

  // 2. Advance pending orders
  const { data: pendingRows } = await sb
    .from("acme_certificates")
    .select("*")
    .in("status", ["PENDING_CHALLENGE", "RENEWING"]);

  if (Array.isArray(pendingRows)) {
    for (const row of pendingRows as AcmeCertificateRow[]) {
      const res = await advanceCertificateOrder(row.id, null, undefined, deps);
      if (res.ok && res.propagated) {
        pendingAdvanced += 1;
      } else if (!res.ok) {
        errors += 1;
      }
    }
  }

  // 3. Start renewal for certificates expiring within 30 days
  const { data: expiringRows } = await sb
    .from("acme_certificates")
    .select("*")
    .eq("status", "ISSUED")
    .gte("expires_at", nowIso)
    .lte("expires_at", renewThresholdIso);

  if (Array.isArray(expiringRows)) {
    for (const row of expiringRows as AcmeCertificateRow[]) {
      const res = await renewOrRetryCertificate(row.id, null, "renew", undefined, deps);
      if (res.ok) {
        renewalsStarted += 1;
      } else {
        errors += 1;
      }
    }
  }

  return { expiredMarked, pendingAdvanced, renewalsStarted, errors };
}
