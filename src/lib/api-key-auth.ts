import crypto from "crypto";
import { NextRequest } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { supabase } from "@/lib/supabase";
import { logActivity } from "@/lib/activity";
import { isCanonicalHostWithinBoundary, normalizeDnsName } from "@/lib/dns-validation";

export type DnsOperation = "CREATE" | "READ" | "UPDATE" | "DELETE";
export type TokenResourceKind = "subdomains" | "dns" | "webhooks" | "certificates";

export interface DnsTokenPolicy {
  allowedZones?: string[];
  allowedDomains?: string[];
  allowedHostnames?: string[];
  allowedPrefixes?: string[];
  lockedHostnames?: string[];
  lockSubdomainApex?: boolean;
  acmeChallengeOnly?: boolean;
  allowedRecordTypes?: string[];
  allowedOperations?: DnsOperation[];
  allowWildcardCerts?: boolean;
  allowPrivateKeyDownload?: boolean;
  allowRootZoneAccess?: boolean;
}

export interface AuthContext {
  userId: string;
  authType: "session" | "api_key";
  apiKeyId?: string;
  applicationName?: string;
  scopes: string[];
  policy: DnsTokenPolicy;
  isUnrestricted: boolean;
}

export type ResolveAuthResult =
  | { ok: true; context: AuthContext }
  | { ok: false; status: 401 | 403; error: string; reason: "UNAUTHENTICATED" | "INVALID_TOKEN" | "EXPIRED" | "REVOKED" | "BANNED" };

export function hashApiKey(rawKey: string): string {
  return crypto.createHash("sha256").update(rawKey, "utf-8").digest("hex");
}

function parseList(val: unknown): string[] | undefined {
  if (!Array.isArray(val)) return undefined;
  const cleaned = val
    .map((v) => (typeof v === "string" ? v.trim() : ""))
    .filter(Boolean);
  return cleaned.length > 0 ? cleaned : undefined;
}

export function sanitizeDnsPolicy(raw: unknown): DnsTokenPolicy {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return {};
  }
  const obj = raw as Record<string, unknown>;
  const opsRaw = parseList(obj.allowedOperations)?.map((o) => o.toUpperCase());
  const validOps = opsRaw?.filter((o): o is DnsOperation =>
    o === "CREATE" || o === "READ" || o === "UPDATE" || o === "DELETE",
  );

  const allowedZones = parseList(obj.allowedZones);
  const allowedDomains = parseList(obj.allowedDomains)?.map(normalizeDnsName);
  const allowedHostnames = parseList(obj.allowedHostnames)?.map(normalizeDnsName);
  const allowedPrefixes = parseList(obj.allowedPrefixes)?.map(normalizeDnsName);
  const lockedHostnames = parseList(obj.lockedHostnames)?.map(normalizeDnsName);
  const allowedRecordTypes = parseList(obj.allowedRecordTypes)?.map((t) => t.toUpperCase());

  const policy: DnsTokenPolicy = {};
  if (allowedZones) policy.allowedZones = allowedZones;
  if (allowedDomains) policy.allowedDomains = allowedDomains;
  if (allowedHostnames) policy.allowedHostnames = allowedHostnames;
  if (allowedPrefixes) policy.allowedPrefixes = allowedPrefixes;
  if (lockedHostnames) policy.lockedHostnames = lockedHostnames;
  if (obj.lockSubdomainApex === true) policy.lockSubdomainApex = true;
  if (obj.acmeChallengeOnly === true) policy.acmeChallengeOnly = true;
  if (allowedRecordTypes) policy.allowedRecordTypes = allowedRecordTypes;
  if (validOps && validOps.length > 0) policy.allowedOperations = validOps;
  if (obj.allowWildcardCerts === true) policy.allowWildcardCerts = true;
  if (obj.allowPrivateKeyDownload === true) policy.allowPrivateKeyDownload = true;
  if (obj.allowRootZoneAccess === true) policy.allowRootZoneAccess = true;
  return policy;
}

function policyHasConstraints(policy: DnsTokenPolicy, scopes: string[]): boolean {
  if (scopes.length > 0) return true;
  return Boolean(
    policy.allowedZones?.length ||
      policy.allowedDomains?.length ||
      policy.allowedHostnames?.length ||
      policy.allowedPrefixes?.length ||
      policy.lockedHostnames?.length ||
      policy.lockSubdomainApex ||
      policy.acmeChallengeOnly ||
      policy.allowedRecordTypes?.length ||
      policy.allowedOperations?.length,
  );
}

interface ApiKeyRow {
  id: string;
  user_id: string;
  key?: string | null;
  key_hash?: string | null;
  key_prefix?: string | null;
  scopes?: string[] | null;
  application_name?: string | null;
  dns_policy?: unknown;
  expires_at?: string | null;
  revoked_at?: string | null;
}

async function isUserBanned(userId: string): Promise<boolean> {
  const { data: user } = await supabase
    .from("users")
    .select("is_banned")
    .eq("id", userId)
    .maybeSingle();
  return user?.is_banned === true;
}

export async function authenticateRawApiKey(rawKey: string): Promise<ResolveAuthResult> {
  const trimmed = rawKey.trim();
  if (!trimmed) {
    return { ok: false, status: 401, error: "Unauthorized", reason: "INVALID_TOKEN" };
  }

  const keyHash = hashApiKey(trimmed);

  // 1. Prefer hashed lookup
  let apiKey: ApiKeyRow | null = null;
  const byHash = await supabase
    .from("api_keys")
    .select("*")
    .eq("key_hash", keyHash)
    .maybeSingle();
  if (byHash.data) {
    apiKey = byHash.data as ApiKeyRow;
  }

  // 2. Safe transition fallback for pre-migration legacy plaintext rows
  if (!apiKey) {
    const byPlain = await supabase
      .from("api_keys")
      .select("*")
      .eq("key", trimmed)
      .maybeSingle();
    if (byPlain.data) {
      const candidate = byPlain.data as ApiKeyRow;
      if (candidate.key && !candidate.key.includes("...") && !candidate.key.includes("__hashed_")) {
        apiKey = candidate;
        // Lazily backfill hash & prefix non-destructively
        try {
          await supabase
            .from("api_keys")
            .update({
              key_hash: keyHash,
              key_prefix: candidate.key_prefix || trimmed.slice(0, 12),
            })
            .eq("id", candidate.id);
        } catch {
          // Non-fatal if migration 021 hasn't been applied yet
        }
      }
    }
  }

  if (!apiKey) {
    return { ok: false, status: 401, error: "Invalid API key", reason: "INVALID_TOKEN" };
  }

  if (apiKey.revoked_at) {
    return { ok: false, status: 401, error: "API key has been revoked", reason: "REVOKED" };
  }

  if (apiKey.expires_at) {
    const expMs = new Date(apiKey.expires_at).getTime();
    if (Number.isFinite(expMs) && expMs <= Date.now()) {
      return { ok: false, status: 401, error: "API key has expired", reason: "EXPIRED" };
    }
  }

  if (await isUserBanned(apiKey.user_id)) {
    return { ok: false, status: 403, error: "Account suspended", reason: "BANNED" };
  }

  try {
    await supabase
      .from("api_keys")
      .update({ last_used: new Date().toISOString() })
      .eq("id", apiKey.id);
  } catch {
    // Ignore transient last_used update error
  }

  const scopes = Array.isArray(apiKey.scopes) ? apiKey.scopes.filter((s): s is string => typeof s === "string") : [];
  const policy = sanitizeDnsPolicy(apiKey.dns_policy);

  return {
    ok: true,
    context: {
      userId: apiKey.user_id,
      authType: "api_key",
      apiKeyId: apiKey.id,
      applicationName: apiKey.application_name || undefined,
      scopes,
      policy,
      isUnrestricted: !policyHasConstraints(policy, scopes),
    },
  };
}

export async function resolveAuthContext(req: NextRequest): Promise<ResolveAuthResult> {
  const authHeader = req.headers.get("authorization");
  if (authHeader?.startsWith("Bearer ")) {
    const rawKey = authHeader.slice("Bearer ".length).trim();
    return authenticateRawApiKey(rawKey);
  }

  const session = await getServerSession(authOptions);
  const userId = (session?.user as { id?: string })?.id ?? null;
  if (!userId) {
    return { ok: false, status: 401, error: "Unauthorized", reason: "UNAUTHENTICATED" };
  }

  if (await isUserBanned(userId)) {
    return { ok: false, status: 403, error: "Account suspended", reason: "BANNED" };
  }

  return {
    ok: true,
    context: {
      userId,
      authType: "session",
      scopes: [],
      policy: {},
      isUnrestricted: true,
    },
  };
}

function legacyScopeAllows(
  scopes: string[],
  resource: TokenResourceKind,
  operation: DnsOperation,
): boolean {
  if (scopes.length === 0) return true;
  if (scopes.includes("*") || scopes.includes("admin")) return true;

  const isWrite = operation !== "READ";
  const readScope = `${resource}:read`;
  const writeScope = `${resource}:write`;

  if (resource === "certificates") {
    if (isWrite) {
      return scopes.includes(writeScope) || scopes.includes("dns:write");
    }
    return scopes.includes(readScope) || scopes.includes(writeScope) || scopes.includes("dns:read") || scopes.includes("dns:write");
  }

  if (isWrite) {
    return scopes.includes(writeScope);
  }
  return scopes.includes(readScope) || scopes.includes(writeScope);
}

export interface ScopeCheckRequest {
  resource: TokenResourceKind;
  operation: DnsOperation;
  collectionList?: boolean;
  zoneId?: string | null;
  domain?: string | null;
  hostname?: string | null;
  recordType?: string | null;
  wildcard?: boolean;
  privateKeyDownload?: boolean;
}

export async function authorizeTokenScope(
  ctx: AuthContext,
  check: ScopeCheckRequest,
  req?: NextRequest,
): Promise<{ allowed: true } | { allowed: false; status: 403; error: string }> {
  if (ctx.authType === "session" || ctx.isUnrestricted) {
    return { allowed: true };
  }

  const deny = async (reason: string) => {
    await logActivity({
      userId: ctx.userId,
      type: "API_KEY_PERMISSION_DENIED",
      description: `API key (${ctx.apiKeyId}) denied: ${reason}`,
      metadata: {
        apiKeyId: ctx.apiKeyId,
        applicationName: ctx.applicationName,
        resource: check.resource,
        operation: check.operation,
        domain: check.domain ?? null,
        hostname: check.hostname ?? null,
        recordType: check.recordType ?? null,
        reason,
      },
      ip: req?.headers.get("x-forwarded-for") ?? undefined,
      userAgent: req?.headers.get("user-agent") ?? undefined,
    });
    return { allowed: false as const, status: 403 as const, error: `Forbidden: ${reason}` };
  };

  const { policy, scopes } = ctx;

  // 1. Legacy resource scopes
  if (!legacyScopeAllows(scopes, check.resource, check.operation)) {
    return deny(`Token lacks ${check.resource} ${check.operation} scope`);
  }

  // 2. Operation-level restriction
  if (policy.allowedOperations?.length && !policy.allowedOperations.includes(check.operation)) {
    return deny(`Operation "${check.operation}" is not permitted for this API key`);
  }

  const isCollectionRead =
    (check.collectionList === true && check.operation === "READ") ||
    check.resource === "webhooks";

  // 3. Zone restriction
  if (!isCollectionRead && policy.allowedZones?.length) {
    const targetZone = check.zoneId?.trim();
    if (!targetZone || !policy.allowedZones.includes(targetZone)) {
      return deny(`Zone "${targetZone || "unknown"}" is not allowed for this API key`);
    }
  }

  // 4. Root domain restriction
  const normalizedDomain = check.domain ? normalizeDnsName(check.domain) : "";
  if (!isCollectionRead && policy.allowedDomains?.length) {
    if (!normalizedDomain || !policy.allowedDomains.includes(normalizedDomain)) {
      return deny(`Domain "${normalizedDomain || "unknown"}" is not allowed for this API key`);
    }
  }

  // 5. Hostname & safe canonical prefix restrictions
  if (check.hostname) {
    const candidateHost = normalizeDnsName(check.hostname).replace(/^\*\./, "");

    if (normalizedDomain && candidateHost === normalizedDomain && !policy.allowRootZoneAccess) {
      return deny(`Root domain "${normalizedDomain}" access is denied for this API key`);
    }

    if (policy.allowedHostnames?.length || policy.allowedPrefixes?.length) {
      const exactMatch = Boolean(
        policy.allowedHostnames?.some((h) => {
          const cleanH = normalizeDnsName(h);
          return candidateHost === cleanH || (check.resource === "certificates" && candidateHost === `_acme-challenge.${cleanH}`);
        }),
      );

      const prefixMatch = Boolean(
        policy.allowedPrefixes?.some((prefix) => {
          const cleanPrefix = normalizeDnsName(prefix);
          // Reject bare single-label prefixes without a domain if domain check cannot anchor them;
          // if single label, anchor to normalizedDomain so "alpha" becomes "alpha.example.com".
          const anchored = cleanPrefix.includes(".")
            ? cleanPrefix
            : normalizedDomain
              ? `${cleanPrefix}.${normalizedDomain}`
              : "";
          if (!anchored) return false;
          if (isCanonicalHostWithinBoundary(candidateHost, anchored, { allowExact: true, allowChildren: true })) {
            return true;
          }
          if (check.resource === "certificates" && candidateHost.startsWith("_acme-challenge.")) {
            return isCanonicalHostWithinBoundary(
              candidateHost.slice("_acme-challenge.".length),
              anchored,
              { allowExact: true, allowChildren: true },
            );
          }
          return false;
        }),
      );

      if (!exactMatch && !prefixMatch) {
        return deny(`Hostname "${candidateHost}" is outside this API key's allowed hostnames/prefixes`);
      }
    }

    // Per-prefix apex & explicit hostname write locks (protects project apex from staging app tokens)
    if (check.operation !== "READ") {
      if (
        policy.lockedHostnames?.some((locked) => {
          const cleanLocked = normalizeDnsName(locked);
          return (
            candidateHost === cleanLocked ||
            (check.resource === "certificates" &&
              candidateHost === `_acme-challenge.${cleanLocked}`)
          );
        })
      ) {
        return deny(`Hostname "${candidateHost}" is locked against mutations by this API key policy`);
      }

      if (
        policy.acmeChallengeOnly &&
        check.resource === "subdomains"
      ) {
        return deny(
          "ACME DNS-01 challenge token cannot create, modify, or delete subdomains",
        );
      }

      if (
        policy.acmeChallengeOnly &&
        check.resource === "dns"
      ) {
        const reqType = (check.recordType || "").trim().toUpperCase();
        const isChallengeHost =
          candidateHost.startsWith("_acme-challenge.") || candidateHost === "_acme-challenge";
        if (!isChallengeHost || (reqType && reqType !== "TXT")) {
          return deny(
            `ACME DNS-01 challenge token can only manage _acme-challenge TXT records (rejected ${reqType || "record"} "${candidateHost}")`,
          );
        }
      }

      if (
        policy.lockSubdomainApex &&
        check.resource !== "certificates" &&
        policy.allowedPrefixes?.some((prefix) => {
          const cleanPrefix = normalizeDnsName(prefix);
          const anchored = cleanPrefix.includes(".")
            ? cleanPrefix
            : normalizedDomain
              ? `${cleanPrefix}.${normalizedDomain}`
              : "";
          return Boolean(anchored && candidateHost === anchored);
        })
      ) {
        return deny(
          `Apex record "${candidateHost}" is locked by lockSubdomainApex; only child/challenge records may be modified`,
        );
      }
    }
  }

  // 6. DNS record-type restriction
  if (check.recordType && policy.allowedRecordTypes?.length) {
    const reqType = check.recordType.trim().toUpperCase();
    if (!policy.allowedRecordTypes.includes(reqType)) {
      return deny(`Record type "${reqType}" is not allowed for this API key`);
    }
  }

  // 7. Wildcard & Private-key explicit gates for API keys
  if (check.wildcard && policy.allowWildcardCerts === false) {
    return deny("Wildcard certificate issuance is not permitted for this API key");
  }
  if (check.wildcard && (policy.allowedHostnames?.length || policy.allowedPrefixes?.length) && !policy.allowWildcardCerts) {
    return deny("Scoped API key requires allowWildcardCerts=true to issue wildcard certificates");
  }
  if (check.privateKeyDownload) {
    const hasKeyScope = scopes.includes("certificates:key") || policy.allowPrivateKeyDownload === true;
    if (!hasKeyScope) {
      return deny("API key lacks explicit private key download permission (certificates:key)");
    }
  }

  return { allowed: true };
}
