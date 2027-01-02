import { isIP } from "node:net";
import { supabase as defaultSupabase } from "@/lib/supabase";
import {
  createDnsRecord as cfCreateDnsRecord,
  deleteDnsRecord as cfDeleteDnsRecord,
  listDnsRecords as cfListDnsRecords,
} from "@/lib/cloudflare";
import { inspectDnsTargetSafety } from "@/lib/abuse-detection";
import { logActivity } from "@/lib/activity";
import { sendCustomAdminEmail, sendNotificationEmail } from "@/lib/email";
import { getSettings, updateSetting } from "@/lib/settings-store";
import { cleanupDomainVerificationsForSubdomains } from "@/lib/platform-verifications";

export type ReputationCheckStatus = "malicious" | "clean" | "unchecked" | "error" | "review";

export interface ReputationMatch {
  malicious: boolean;
  checked: boolean;
  status: ReputationCheckStatus;
  provider: string;
  reason?: string;
  warning?: string;
  isSharedHost?: boolean;
  requiresManualReview?: boolean;
  autoSuspend?: boolean;
  urlStatus?: "online" | "offline" | "unknown";
}

export interface ReputationExemption {
  subdomainId: string;
  fqdn: string;
  target: string;
  approvedAt: string;
  approvedBy?: string | null;
  reason?: string | null;
}

export interface ReputationDeps {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase?: any;
  createDnsRecord?: typeof cfCreateDnsRecord;
  deleteDnsRecord?: typeof cfDeleteDnsRecord;
  listDnsRecords?: typeof cfListDnsRecords;
  logActivity?: typeof logActivity;
  sendAdminAlert?: (params: {
    to: string;
    subject: string;
    heading: string;
    message: string;
    ctaLabel?: string;
    ctaUrl?: string;
  }) => Promise<unknown>;
  sendOwnerNotice?: (email: string, fqdn: string, reason: string) => Promise<unknown>;
  checkHostReputation?: (
    target: string,
    recordType: string,
  ) => Promise<
    Partial<ReputationMatch> & {
      malicious: boolean;
      provider: string;
    }
  >;
  getSettings?: typeof getSettings;
  updateSetting?: typeof updateSetting;
  warnLog?: (msg: string) => void;
  now?: () => Date;
  batchSize?: number;
  concurrency?: number;
  maxItems?: number;
  timeBudgetMs?: number;
  queryPageSize?: number;
}

/**
 * Multi-tenant / shared PaaS & CNAME target suffixes where host-level hits
 * must go to manual review rather than automatic subdomain suspension.
 */
const SHARED_HOSTING_SUFFIXES = new Set([
  "vercel-dns.com",
  "vercel.app",
  "now.sh",
  "netlifyglobalcdn.com",
  "netlify.app",
  "herokudns.com",
  "herokuapp.com",
  "github.io",
  "github.map.fastly.net",
  "githubusercontent.com",
  "gitlab.io",
  "bitbucket.io",
  "pages.dev",
  "workers.dev",
  "r2.dev",
  "trycloudflare.com",
  "cloudflare.net",
  "cdn.cloudflare.net",
  "ghs.googlehosted.com",
  "googlehosted.com",
  "onrender.com",
  "railway.app",
  "fly.dev",
  "fly.io",
  "appspot.com",
  "web.app",
  "firebaseapp.com",
  "cloudfront.net",
  "azurewebsites.net",
  "azurefd.net",
  "trafficmanager.net",
  "blob.core.windows.net",
  "s3.amazonaws.com",
  "storage.googleapis.com",
  "replit.app",
  "repl.co",
  "glitch.me",
  "surge.sh",
  "deno.dev",
  "ngrok.io",
  "ngrok-free.app",
  "blogspot.com",
  "wordpress.com",
  "wixsite.com",
  "webflow.io",
  "notion.site",
]);

/**
 * Well-known shared PaaS, reverse-proxy, and CDN anycast IPv4 ranges.
 */
const SHARED_HOSTING_IPV4_CIDRS: Array<[string, number]> = [
  ["76.76.21.0", 24],     // Vercel edge
  ["216.198.79.0", 24],   // Vercel anycast
  ["185.199.108.0", 22],  // GitHub Pages
  ["140.82.112.0", 20],   // GitHub infrastructure
  ["75.2.60.5", 32],      // Netlify load balancer
  ["99.83.231.61", 32],   // Netlify load balancer
  ["104.16.0.0", 12],     // Cloudflare anycast
  ["172.64.0.0", 13],     // Cloudflare anycast
  ["151.101.0.0", 16],    // Fastly CDN
  ["13.32.0.0", 15],      // AWS CloudFront
  ["52.84.0.0", 15],      // AWS CloudFront
];

function ipv4ToInt(ip: string): number | null {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  let val = 0;
  for (const part of parts) {
    if (!/^\d+$/.test(part)) return null;
    const n = Number(part);
    if (!Number.isInteger(n) || n < 0 || n > 255) return null;
    val = (val << 8) | n;
  }
  return val >>> 0;
}

export function isSharedHostingIp(rawIp: string, extraSharedIps: string[] = []): boolean {
  const ip = String(rawIp || "").trim().toLowerCase();
  if (!ip || !isIP(ip)) return false;

  if (extraSharedIps.some((x) => x.trim().toLowerCase() === ip)) {
    return true;
  }

  const targetInt = ipv4ToInt(ip);
  if (targetInt === null) return false;

  for (const [baseIp, prefix] of SHARED_HOSTING_IPV4_CIDRS) {
    const baseInt = ipv4ToInt(baseIp);
    if (baseInt === null) continue;
    const mask = prefix === 0 ? 0 : (~((1 << (32 - prefix)) - 1)) >>> 0;
    if ((targetInt & mask) === (baseInt & mask)) {
      return true;
    }
  }
  return false;
}

export function isSharedHostingDomain(rawHost: string): boolean {
  const host = String(rawHost || "").trim().toLowerCase().replace(/\.+$/, "");
  if (!host || isIP(host)) return false;
  for (const suffix of SHARED_HOSTING_SUFFIXES) {
    if (host === suffix || host.endsWith(`.${suffix}`)) {
      return true;
    }
  }
  return false;
}

export function isSharedHostingTarget(rawHost: string, extraSharedIps: string[] = []): boolean {
  return isSharedHostingDomain(rawHost) || isSharedHostingIp(rawHost, extraSharedIps);
}

function normalizeTargetHost(type: string, rawContent: string): string {
  const clean = String(rawContent || "").trim().toLowerCase().replace(/\.+$/, "");
  if (type === "MX" || type === "SRV") {
    return clean.split(/\s+/).pop() || clean;
  }
  return clean;
}

function parseExemptions(raw: string | undefined): ReputationExemption[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ReputationExemption[]) : [];
  } catch {
    return [];
  }
}

export function isTargetExempted(
  exemptions: ReputationExemption[],
  subdomainId: string,
  fqdn: string,
  recordType: string,
  rawTarget: string,
): boolean {
  const normalizedTarget = normalizeTargetHost(recordType, rawTarget);
  const cleanFqdn = String(fqdn || "").trim().toLowerCase().replace(/\.+$/, "");
  if (!normalizedTarget) return false;
  return exemptions.some(
    (ex) =>
      (ex.subdomainId === subdomainId ||
        (cleanFqdn && ex.fqdn.toLowerCase() === cleanFqdn)) &&
      ex.target.toLowerCase() === normalizedTarget,
  );
}

function isCloudflareNotFoundError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /record does not exist|not found|81044|404/i.test(msg);
}

async function fetchAllPaginated<T>(
  fetchPage: (from: number, to: number) => Promise<{ data: T[] | null; error?: unknown }>,
  pageSize = 200,
): Promise<T[]> {
  const size = Math.max(1, pageSize);
  const all: T[] = [];
  let from = 0;
  while (true) {
    const { data, error } = await fetchPage(from, from + size - 1);
    if (error || !Array.isArray(data) || data.length === 0) break;
    all.push(...data);
    if (data.length < size) break;
    from += size;
  }
  return all;
}

async function queryUrlhausHost(
  host: string,
  warnLog: (msg: string) => void,
): Promise<ReputationMatch> {
  if (process.env.URLHAUS_ENABLED === "false") {
    const warning = "URLhaus reputation lookup is disabled (URLHAUS_ENABLED=false); target not verified.";
    warnLog(`[url-reputation] ${warning}`);
    return {
      malicious: false,
      checked: false,
      status: "unchecked",
      provider: "urlhaus-disabled",
      warning,
    };
  }

  const authKey = process.env.URLHAUS_AUTH_KEY?.trim();
  if (!authKey) {
    const warning =
      "URLHAUS_AUTH_KEY is not configured; external URLhaus lookup skipped and target will NOT be recorded as safe.";
    warnLog(`[url-reputation] ${warning}`);
    return {
      malicious: false,
      checked: false,
      status: "unchecked",
      provider: "urlhaus-unconfigured",
      warning,
    };
  }

  const url = process.env.URLHAUS_API_URL || "https://urlhaus-api.abuse.ch/v1/host/";
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        "Auth-Key": authKey,
      },
      body: new URLSearchParams({ host }).toString(),
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) {
      const warning = `URLhaus lookup failed for "${host}" with HTTP ${res.status}; target not marked safe.`;
      warnLog(`[url-reputation] ${warning}`);
      return {
        malicious: false,
        checked: false,
        status: "error",
        provider: "urlhaus",
        warning,
      };
    }

    const data = (await res.json().catch(() => null)) as {
      query_status?: string;
      urls_count?: number;
      blacklists?: Record<string, string>;
      urls?: Array<{ url_status?: string }>;
    } | null;

    if (!data || !data.query_status) {
      const warning = `URLhaus returned malformed response for "${host}"; target not marked safe.`;
      warnLog(`[url-reputation] ${warning}`);
      return {
        malicious: false,
        checked: false,
        status: "error",
        provider: "urlhaus",
        warning,
      };
    }

    const onlineUrls = Array.isArray(data.urls)
      ? data.urls.filter((u) => String(u.url_status || "").toLowerCase() === "online")
      : [];

    const blHits = Object.entries(data.blacklists || {}).filter(
      ([, v]) => typeof v === "string" && v !== "not listed",
    );

    if (data.query_status === "ok" && onlineUrls.length > 0) {
      return {
        malicious: true,
        autoSuspend: true,
        urlStatus: "online",
        checked: true,
        status: "malicious",
        provider: "urlhaus",
        reason: `Confirmed currently online URLhaus threat (${onlineUrls.length} online URL(s)${blHits.length > 0 ? `, blacklists: ${blHits.map(([k]) => k).join(", ")}` : ""})`,
      };
    }

    // Blacklist match without any live online URLhaus URL -> manual review only, never auto-suspend
    if (data.query_status === "ok" && blHits.length > 0) {
      return {
        malicious: false,
        autoSuspend: false,
        urlStatus: "offline",
        checked: true,
        status: "review",
        requiresManualReview: true,
        provider: "urlhaus-blacklist",
        reason: `URLhaus reported blacklist hit(s) (${blHits.map(([k]) => k).join(", ")}) with no currently online URLs; queued for manual review.`,
      };
    }

    return {
      malicious: false,
      autoSuspend: false,
      urlStatus: Array.isArray(data.urls) && data.urls.length > 0 ? "offline" : "unknown",
      checked: true,
      status: "clean",
      provider: "urlhaus",
    };
  } catch (err) {
    const warning = `URLhaus lookup error for "${host}": ${err instanceof Error ? err.message : String(err)}`;
    warnLog(`[url-reputation] ${warning}`);
    return {
      malicious: false,
      checked: false,
      status: "error",
      provider: "urlhaus",
      warning,
    };
  }
}

/**
 * Commercial Google Cloud Web Risk API lookup (routed to manual review rather than auto-suspend).
 */
async function queryGoogleWebRisk(
  host: string,
  warnLog: (msg: string) => void,
): Promise<ReputationMatch | null> {
  const apiKey = process.env.GOOGLE_WEB_RISK_API_KEY?.trim();
  if (!apiKey || isIP(host)) {
    return null;
  }

  for (const scheme of ["https", "http"] as const) {
    try {
      const endpoint = new URL("https://webrisk.googleapis.com/v1/uris:search");
      endpoint.searchParams.set("uri", `${scheme}://${host}/`);
      endpoint.searchParams.append("threatTypes", "MALWARE");
      endpoint.searchParams.append("threatTypes", "SOCIAL_ENGINEERING");
      endpoint.searchParams.append("threatTypes", "UNWANTED_SOFTWARE");
      endpoint.searchParams.set("key", apiKey);

      const res = await fetch(endpoint.toString(), {
        method: "GET",
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) {
        const warning = `Google Web Risk lookup failed for "${host}" with HTTP ${res.status}; target not marked safe.`;
        warnLog(`[url-reputation] ${warning}`);
        return {
          malicious: false,
          checked: false,
          status: "error",
          provider: "google-webrisk",
          warning,
        };
      }

      const json = (await res.json().catch(() => null)) as {
        threat?: { threatTypes?: string[] };
      } | null;
      if (!json) {
        const warning = `Google Web Risk returned invalid JSON for "${host}".`;
        warnLog(`[url-reputation] ${warning}`);
        return {
          malicious: false,
          checked: false,
          status: "error",
          provider: "google-webrisk",
          warning,
        };
      }
      if (json.threat?.threatTypes && json.threat.threatTypes.length > 0) {
        return {
          malicious: false,
          autoSuspend: false,
          checked: true,
          status: "review",
          requiresManualReview: true,
          provider: "google-webrisk",
          reason: `Google Web Risk flagged "${host}" (${json.threat.threatTypes.join(", ")}); queued for manual review.`,
        };
      }
    } catch (err) {
      const warning = `Google Web Risk lookup error for "${host}": ${err instanceof Error ? err.message : String(err)}`;
      warnLog(`[url-reputation] ${warning}`);
      return {
        malicious: false,
        checked: false,
        status: "error",
        provider: "google-webrisk",
        warning,
      };
    }
  }

  return {
    malicious: false,
    checked: true,
    status: "clean",
    provider: "google-webrisk",
  };
}

function applySharedAndOnlinePolicy(
  host: string,
  hit: ReputationMatch,
  extraSharedIps: string[] = [],
): ReputationMatch {
  if (!hit.malicious && !hit.requiresManualReview) return hit;

  if (isSharedHostingTarget(host, extraSharedIps)) {
    return {
      malicious: false,
      autoSuspend: false,
      checked: true,
      status: "review",
      provider: hit.provider,
      isSharedHost: true,
      requiresManualReview: true,
      reason: `Shared hosting/IP target "${host}" matched ${hit.provider} (${hit.reason || "host match"}); queued for manual review instead of auto-suspending.`,
    };
  }

  if (hit.urlStatus === "offline") {
    return {
      malicious: false,
      autoSuspend: false,
      urlStatus: "offline",
      checked: true,
      status: "clean",
      provider: hit.provider,
    };
  }

  // Require live online URLhaus signal for automated takedown (local-policy hits go to manual review)
  const isLiveOnlineUrlhaus =
    hit.provider.startsWith("urlhaus") &&
    (hit.urlStatus === "online" || hit.autoSuspend === true);

  if (hit.provider !== "local-policy" && (isLiveOnlineUrlhaus || hit.autoSuspend === true)) {
    return { ...hit, malicious: true, autoSuspend: true, status: "malicious" };
  }

  return {
    malicious: false,
    autoSuspend: false,
    checked: true,
    status: "review",
    requiresManualReview: true,
    provider: hit.provider,
    reason: hit.reason || `Reputation signal from ${hit.provider} queued for manual review.`,
  };
}

export async function checkTargetReputation(
  rawTarget: string,
  recordType: string,
  deps: ReputationDeps = {},
): Promise<ReputationMatch> {
  const type = String(recordType || "A").toUpperCase();
  const host = normalizeTargetHost(type, rawTarget);
  const warnLog = deps.warnLog ?? ((msg: string) => console.warn(msg));
  if (!host) {
    return { malicious: false, checked: false, status: "unchecked", provider: "none" };
  }

  let blockedDomains: string[] = [];
  let blockedIps: string[] = [];
  let sharedTargetIps: string[] = [];
  try {
    const settings = await (deps.getSettings ?? getSettings)();
    blockedDomains = String(settings.blockedTargetDomains || "")
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    blockedIps = String(settings.blockedTargetIps || "")
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    sharedTargetIps = String(settings.sharedTargetIps || "")
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
  } catch {}

  const safety = inspectDnsTargetSafety({
    type,
    content: rawTarget,
    blockedDomains,
    blockedIps,
  });
  if (!safety.allowed) {
    return {
      malicious: false,
      autoSuspend: false,
      checked: true,
      status: "review",
      requiresManualReview: true,
      provider: "local-policy",
      reason: safety.reason || "Flagged by SubDNS security policy; queued for manual review",
    };
  }

  if (deps.checkHostReputation) {
    try {
      const rawCustom = await deps.checkHostReputation(host, type);
      const custom: ReputationMatch = {
        malicious: Boolean(rawCustom.malicious),
        autoSuspend: rawCustom.autoSuspend,
        urlStatus: rawCustom.urlStatus,
        checked: rawCustom.checked ?? true,
        status:
          rawCustom.status ??
          (rawCustom.malicious ? "malicious" : rawCustom.checked === false ? "error" : "clean"),
        provider: rawCustom.provider || "custom",
        reason: rawCustom.reason,
        warning: rawCustom.warning,
        requiresManualReview: rawCustom.requiresManualReview,
      };
      return applySharedAndOnlinePolicy(host, custom, sharedTargetIps);
    } catch (err) {
      const warning = `Custom reputation lookup failed for "${host}": ${err instanceof Error ? err.message : String(err)}`;
      warnLog(`[url-reputation] ${warning}`);
      return {
        malicious: false,
        checked: false,
        status: "error",
        provider: "custom",
        warning,
      };
    }
  }

  if (type === "A" || type === "AAAA" || type === "CNAME" || type === "MX" || type === "NS") {
    const urlhaus = await queryUrlhausHost(host, warnLog);
    if (urlhaus.malicious || urlhaus.requiresManualReview) {
      return applySharedAndOnlinePolicy(host, urlhaus, sharedTargetIps);
    }

    const webRisk = await queryGoogleWebRisk(host, warnLog);
    if (webRisk && (webRisk.malicious || webRisk.requiresManualReview)) {
      return applySharedAndOnlinePolicy(host, webRisk, sharedTargetIps);
    }

    if (urlhaus.checked || webRisk?.checked) {
      if (!urlhaus.checked && webRisk?.status === "error") {
        return webRisk;
      }
      if (urlhaus.status === "error" || webRisk?.status === "error") {
        return urlhaus.status === "error" ? urlhaus : webRisk!;
      }
      return {
        malicious: false,
        checked: true,
        status: "clean",
        provider: urlhaus.checked ? urlhaus.provider : webRisk!.provider,
      };
    }

    return webRisk?.status === "error" ? webRisk : urlhaus;
  }

  return {
    malicious: false,
    checked: false,
    status: "unchecked",
    provider: "non-host-record",
  };
}

/**
 * Suspends a subdomain and deletes EVERY Cloudflare DNS record belonging to it
 * (primary, DB child records, and any untracked live zone records under its FQDN).
 * Preserves any cloudflare_id whose deletion fails so later sweeps can retry cleanly.
 */
export interface PendingCfDeletion {
  cfId: string;
  zoneId?: string | null;
  subdomainId: string;
  fqdn: string;
}

function parsePendingCfDeletions(raw: string | undefined): PendingCfDeletion[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as PendingCfDeletion[]) : [];
  } catch {
    return [];
  }
}

export async function takedownSubdomainRecords(params: {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase?: any;
  subdomainId: string;
  zoneId?: string;
  deleteDnsRecord?: typeof cfDeleteDnsRecord;
  listDnsRecords?: typeof cfListDnsRecords;
  getSettings?: typeof getSettings;
  updateSetting?: typeof updateSetting;
  warnLog?: (msg: string) => void;
}): Promise<{
  ok: boolean;
  removedRecords: number;
  failedDeletions: number;
}> {
  const sb = params.supabase ?? defaultSupabase;
  const delDns = params.deleteDnsRecord ?? cfDeleteDnsRecord;
  const listDns = params.listDnsRecords ?? cfListDnsRecords;
  const getSettingsFn = params.getSettings ?? getSettings;
  const updateSettingFn = params.updateSetting ?? updateSetting;
  const warnLog = params.warnLog ?? ((m: string) => console.warn(m));

  const { data: sub } = await sb
    .from("subdomains")
    .select("id, name, domain, full_domain, cloudflare_id, status, dns_records(id, cloudflare_id, name)")
    .eq("id", params.subdomainId)
    .maybeSingle();

  if (!sub) {
    return { ok: false, removedRecords: 0, failedDeletions: 0 };
  }

  let zoneId = typeof params.zoneId === "string" && params.zoneId.trim()
    ? params.zoneId.trim()
    : undefined;
  if (!zoneId) {
    const { data: rootDomain } = await sb
      .from("root_domains")
      .select("zone_id")
      .eq("domain", sub.domain)
      .maybeSingle();
    zoneId =
      typeof rootDomain?.zone_id === "string" && rootDomain.zone_id.trim()
        ? rootDomain.zone_id.trim()
        : undefined;
  }

  const subFull = String(sub.full_domain || `${sub.name}.${sub.domain}`).toLowerCase();
  const cfIdsToDelete = new Set<string>();

  if (sub.cloudflare_id) cfIdsToDelete.add(String(sub.cloudflare_id));
  const dbChildren = Array.isArray(sub.dns_records) ? sub.dns_records : [];
  for (const rec of dbChildren) {
    if (rec.cloudflare_id) cfIdsToDelete.add(String(rec.cloudflare_id));
  }

  if (!zoneId) {
    warnLog(
      `[url-reputation] Refusing Cloudflare DNS takedown for ${subFull}: root domain "${sub.domain}" has no zone_id`,
    );
    await sb.from("dns_records").update({ status: "SUSPENDED" }).eq("subdomain_id", sub.id);
    await sb.from("subdomains").update({ status: "SUSPENDED" }).eq("id", sub.id);
    await cleanupDomainVerificationsForSubdomains({
      subdomainIds: [sub.id],
      mode: "suspend",
      supabase: sb,
      deleteDnsRecord: delDns,
      warnLog,
    });
    return {
      ok: false,
      removedRecords: 0,
      failedDeletions: cfIdsToDelete.size,
    };
  }

  // Also sweep live Cloudflare zone records matching apex or *.subFull (e.g. untracked _acme-challenge or extra records)
  try {
    let page = 1;
    while (page <= 10) {
      const cfList = await listDns({ page, per_page: 100 }, zoneId);
      const batch = Array.isArray(cfList?.result) ? cfList.result : [];
      for (const r of batch) {
        const rName = String(r.name || "").toLowerCase().replace(/\.+$/, "");
        if (rName === subFull || rName.endsWith(`.${subFull}`)) {
          if (r.id) cfIdsToDelete.add(String(r.id));
        }
      }
      if (batch.length < 100) break;
      page += 1;
    }
  } catch (err) {
    warnLog(
      `[url-reputation] Could not list live Cloudflare records for ${subFull}: ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  // Immediately mark subdomain + DB records SUSPENDED so all user writes are blocked
  await sb.from("dns_records").update({ status: "SUSPENDED" }).eq("subdomain_id", sub.id);
  await sb.from("subdomains").update({ status: "SUSPENDED" }).eq("id", sub.id);

  let removedRecords = 0;
  let failedDeletions = 0;
  const succeededCfIds = new Set<string>();
  const failedCfIds = new Set<string>();
  const storedDbCfIds = new Set<string>();
  if (sub.cloudflare_id) storedDbCfIds.add(String(sub.cloudflare_id));
  for (const rec of dbChildren) {
    if (rec.cloudflare_id) storedDbCfIds.add(String(rec.cloudflare_id));
  }

  for (const cfId of cfIdsToDelete) {
    try {
      await delDns(cfId, zoneId);
      succeededCfIds.add(cfId);
      removedRecords += 1;
    } catch (err) {
      if (isCloudflareNotFoundError(err)) {
        succeededCfIds.add(cfId);
      } else {
        failedDeletions += 1;
        failedCfIds.add(cfId);
        warnLog(
          `[url-reputation] Failed to delete Cloudflare record ${cfId} for ${subFull} (will retry): ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }
  }

  // Clear cloudflare_id ONLY after deletion succeeded
  if (sub.cloudflare_id && succeededCfIds.has(String(sub.cloudflare_id))) {
    await sb.from("subdomains").update({ cloudflare_id: "" }).eq("id", sub.id);
  }

  for (const rec of dbChildren) {
    if (rec.cloudflare_id && succeededCfIds.has(String(rec.cloudflare_id))) {
      await sb.from("dns_records").update({ cloudflare_id: "" }).eq("id", rec.id);
    }
  }

  // Persist failed deletions for records discovered ONLY in live Cloudflare listing (so retries can still delete them)
  const failedLiveOnlyIds = Array.from(failedCfIds).filter((id) => !storedDbCfIds.has(id));
  if (failedLiveOnlyIds.length > 0) {
    try {
      const sMap = await getSettingsFn().catch(() => ({} as Record<string, string>));
      const pending = parsePendingCfDeletions(sMap.reputation_pending_cf_deletes);
      for (const cfId of failedLiveOnlyIds) {
        if (!pending.some((p) => p.cfId === cfId)) {
          pending.push({ cfId, zoneId: zoneId ?? null, subdomainId: sub.id, fqdn: subFull });
        }
      }
      await updateSettingFn("reputation_pending_cf_deletes", JSON.stringify(pending.slice(-500)));
    } catch {}
  }

  const verCleanup = await cleanupDomainVerificationsForSubdomains({
    subdomainIds: [sub.id],
    mode: "suspend",
    supabase: sb,
    deleteDnsRecord: delDns,
    warnLog,
  });
  removedRecords += verCleanup.removedCount;
  failedDeletions += verCleanup.failedCount;

  return { ok: true, removedRecords, failedDeletions };
}

/**
 * Reverses a suspension by re-creating Cloudflare DNS records from stored DB metadata,
 * restoring subdomains + child dns_records back to ACTIVE, and adding target-specific exemptions.
 */
export async function restoreSubdomainFromSuspension(
  subdomainId: string,
  deps: Pick<
    ReputationDeps,
    "supabase" | "createDnsRecord" | "logActivity" | "now" | "getSettings" | "updateSetting"
  > & { actorUserId?: string; reason?: string; skipExemption?: boolean } = {},
): Promise<{ ok: boolean; restoredRecords: number; error?: string }> {
  const sb = deps.supabase ?? defaultSupabase;
  const createDns = deps.createDnsRecord ?? cfCreateDnsRecord;
  const logFn = deps.logActivity ?? logActivity;
  const getSettingsFn = deps.getSettings ?? getSettings;
  const updateSettingFn = deps.updateSetting ?? updateSetting;

  const { data: sub } = await sb
    .from("subdomains")
    .select("*, dns_records(*)")
    .eq("id", subdomainId)
    .maybeSingle();

  if (!sub) {
    return { ok: false, restoredRecords: 0, error: "Subdomain not found" };
  }

  const { data: rootDomain } = await sb
    .from("root_domains")
    .select("zone_id")
    .eq("domain", sub.domain)
    .maybeSingle();
  const zoneId =
    typeof rootDomain?.zone_id === "string" && rootDomain.zone_id.trim()
      ? rootDomain.zone_id.trim()
      : null;

  if (!zoneId) {
    return {
      ok: false,
      restoredRecords: 0,
      error: `Cloudflare zone_id is not configured for domain "${sub.domain}". DNS restore refused.`,
    };
  }

  let restoredRecords = 0;
  let newPrimaryCfId = sub.cloudflare_id || "";
  const childRecords = Array.isArray(sub.dns_records) ? sub.dns_records : [];

  try {
    if (sub.dns_mode === "DELEGATED") {
      const nsList =
        typeof sub.nameservers === "string"
          ? (JSON.parse(sub.nameservers) as string[])
          : Array.isArray(sub.nameservers)
            ? (sub.nameservers as string[])
            : [];

      const existingNs = childRecords.filter(
        (r: { type: string; status?: string }) =>
          String(r.type).toUpperCase() === "NS" && r.status === "SUSPENDED",
      );

      if (existingNs.length > 0) {
        for (const rec of existingNs) {
          if (!rec.cloudflare_id) {
            const cfRes = await createDns(
              { type: "NS", name: rec.name, content: rec.content, ttl: rec.ttl || 3600 },
              zoneId,
            );
            await sb
              .from("dns_records")
              .update({ status: "ACTIVE", cloudflare_id: cfRes.result?.id || "" })
              .eq("id", rec.id);
          } else {
            await sb.from("dns_records").update({ status: "ACTIVE" }).eq("id", rec.id);
          }
          restoredRecords += 1;
        }
      } else {
        for (const ns of nsList) {
          const cfRes = await createDns(
            { type: "NS", name: sub.name, content: ns, ttl: 3600 },
            zoneId,
          );
          await sb.from("dns_records").insert({
            type: "NS",
            name: sub.name,
            content: ns,
            ttl: 3600,
            proxied: false,
            status: "ACTIVE",
            cloudflare_id: cfRes.result?.id || "",
            subdomain_id: sub.id,
          });
          restoredRecords += 1;
        }
      }
    } else if (sub.target && sub.type) {
      if (!sub.cloudflare_id) {
        const cfRes = await createDns(
          {
            type: sub.type,
            name: sub.name,
            content: sub.target,
            proxied: Boolean(sub.proxied),
            ttl: 1,
          },
          zoneId,
        );
        newPrimaryCfId = cfRes.result?.id || "";
        restoredRecords += 1;
      }
    }

    for (const rec of childRecords) {
      if (rec.status !== "SUSPENDED") continue;
      if (sub.dns_mode === "DELEGATED" && String(rec.type).toUpperCase() === "NS") continue;

      if (!rec.cloudflare_id) {
        const isPrimaryDup =
          sub.dns_mode !== "DELEGATED" &&
          rec.name === sub.name &&
          String(rec.type).toUpperCase() === String(sub.type).toUpperCase() &&
          rec.content === sub.target &&
          Boolean(newPrimaryCfId);

        const cfIdToStore = isPrimaryDup
          ? newPrimaryCfId
          : (
              await createDns(
                {
                  type: rec.type,
                  name: rec.name,
                  content: rec.content,
                  ttl: rec.ttl || 1,
                  proxied: Boolean(rec.proxied),
                  ...(rec.priority !== null && rec.priority !== undefined
                    ? { priority: rec.priority }
                    : {}),
                },
                zoneId,
              )
            ).result?.id || "";

        await sb
          .from("dns_records")
          .update({ status: "ACTIVE", cloudflare_id: cfIdToStore })
          .eq("id", rec.id);
        if (!isPrimaryDup) restoredRecords += 1;
      } else {
        await sb.from("dns_records").update({ status: "ACTIVE" }).eq("id", rec.id);
      }
    }

    await sb
      .from("subdomains")
      .update({ status: "ACTIVE", cloudflare_id: newPrimaryCfId })
      .eq("id", sub.id);

    const nowIso = (deps.now?.() ?? new Date()).toISOString();
    await sb
      .from("abuse_flags")
      .update({
        review_status: "approved",
        reviewer_id: deps.actorUserId ?? null,
        review_note: deps.reason || "Admin restored suspended subdomain",
        reviewed_at: nowIso,
      })
      .eq("subdomain_name", sub.name)
      .eq("target_domain", sub.domain)
      .in("review_status", ["pending", "rejected"]);

    // Add target-specific exemptions so scanner respects this admin restore without exempting future target swaps
    if (!deps.skipExemption) {
      try {
        const settings = await getSettingsFn().catch(() => ({} as Record<string, string>));
        const existing = parseExemptions(settings.reputation_exemptions);
        const subFull = String(sub.full_domain || `${sub.name}.${sub.domain}`).toLowerCase();
        const targetsToExempt = new Set<string>();
        if (sub.target) {
          targetsToExempt.add(normalizeTargetHost(String(sub.type || "A"), String(sub.target)));
        }
        for (const rec of childRecords) {
          if (rec.content) {
            targetsToExempt.add(normalizeTargetHost(String(rec.type || "A"), String(rec.content)));
          }
        }
        for (const tgt of targetsToExempt) {
          if (!tgt) continue;
          const idx = existing.findIndex(
            (e) => e.subdomainId === sub.id && e.target.toLowerCase() === tgt,
          );
          const entry: ReputationExemption = {
            subdomainId: sub.id,
            fqdn: subFull,
            target: tgt,
            approvedAt: nowIso,
            approvedBy: deps.actorUserId ?? null,
            reason: deps.reason || "Admin restored suspended subdomain",
          };
          if (idx >= 0) existing[idx] = entry;
          else existing.push(entry);
        }
        await updateSettingFn("reputation_exemptions", JSON.stringify(existing.slice(-500)));
      } catch {}
    }

    await logFn({
      userId: deps.actorUserId ?? sub.user_id,
      subdomainId: sub.id,
      type: "SECURITY_EVENT",
      description: `Restored suspended subdomain ${sub.full_domain} (${restoredRecords} DNS record(s) re-provisioned)`,
      metadata: { fqdn: sub.full_domain, restoredRecords, actorUserId: deps.actorUserId },
    });

    return { ok: true, restoredRecords };
  } catch (err) {
    return {
      ok: false,
      restoredRecords,
      error: err instanceof Error ? err.message : "Failed to restore Cloudflare DNS records",
    };
  }
}

export interface ReputationScanSummary {
  scanned: number;
  exempted: number;
  verifiedClean: number;
  unchecked: number;
  failed: number;
  matches: number;
  flaggedForReview: number;
  suspendedSubdomains: number;
  removedRecords: number;
  retriedDeletions: number;
  alertedAdmins: number;
  batchesProcessed: number;
  timedOut: boolean;
  durationMs: number;
  fullPassCompleted: boolean;
  fullPassDurationMs: number | null;
}

export async function runTargetReputationRescan(
  deps: ReputationDeps = {},
): Promise<ReputationScanSummary> {
  const sb = deps.supabase ?? defaultSupabase;
  const delDns = deps.deleteDnsRecord ?? cfDeleteDnsRecord;
  const listDns = deps.listDnsRecords ?? cfListDnsRecords;
  const logFn = deps.logActivity ?? logActivity;
  const warnLog = deps.warnLog ?? ((msg: string) => console.warn(msg));
  const getSettingsFn = deps.getSettings ?? getSettings;
  const updateSettingFn = deps.updateSetting ?? updateSetting;

  const queryPageSize = Math.max(1, deps.queryPageSize ?? 200);
  const batchSize = Math.max(1, deps.batchSize ?? 25);
  const concurrency = Math.max(1, deps.concurrency ?? 5);
  const maxItems = Math.max(1, deps.maxItems ?? 150);
  const timeBudgetMs = Math.max(100, deps.timeBudgetMs ?? 20_000);
  const startedAt = Date.now();

  const [activeRecords, activeSubs, suspendedSubsCleanup, suspendedRecsCleanup, rootDomains, settings] =
    await Promise.all([
      fetchAllPaginated<{
        id: string;
        subdomain_id: string;
        type: string;
        name: string;
        content: string;
        status: string;
        cloudflare_id: string | null;
        subdomains: {
          id: string;
          user_id: string;
          name: string;
          domain: string;
          full_domain: string;
          status: string;
        };
      }>(
        (from, to) =>
          sb
            .from("dns_records")
            .select(
              "id, subdomain_id, type, name, content, status, cloudflare_id, subdomains!inner(id, user_id, name, domain, full_domain, status)",
            )
            .eq("status", "ACTIVE")
            .order("id", { ascending: true })
            .range(from, to),
        queryPageSize,
      ),
      fetchAllPaginated<{
        id: string;
        user_id: string;
        name: string;
        domain: string;
        full_domain: string;
        type: string | null;
        target: string | null;
        cloudflare_id: string | null;
        status: string;
      }>(
        (from, to) =>
          sb
            .from("subdomains")
            .select("id, user_id, name, domain, full_domain, type, target, cloudflare_id, status")
            .eq("status", "ACTIVE")
            .order("id", { ascending: true })
            .range(from, to),
        queryPageSize,
      ),
      fetchAllPaginated<{
        id: string;
        domain: string;
        full_domain: string;
        cloudflare_id: string | null;
      }>(
        (from, to) =>
          sb
            .from("subdomains")
            .select("id, domain, full_domain, cloudflare_id")
            .eq("status", "SUSPENDED")
            .order("id", { ascending: true })
            .range(from, to),
        queryPageSize,
      ),
      fetchAllPaginated<{
        id: string;
        cloudflare_id: string | null;
        subdomains?: { domain?: string; full_domain?: string };
      }>(
        (from, to) =>
          sb
            .from("dns_records")
            .select("id, cloudflare_id, subdomains!inner(domain, full_domain)")
            .eq("status", "SUSPENDED")
            .order("id", { ascending: true })
            .range(from, to),
        queryPageSize,
      ),
      fetchAllPaginated<{ domain: string; zone_id?: string | null }>(
        (from, to) =>
          sb
            .from("root_domains")
            .select("domain, zone_id")
            .order("domain", { ascending: true })
            .range(from, to),
        queryPageSize,
      ),
      getSettingsFn().catch(() => ({} as Record<string, string>)),
    ]);

  const zoneByDomain = new Map<string, string | undefined>(
    rootDomains.map((r) => [String(r.domain).toLowerCase(), r.zone_id || undefined]),
  );
  const exemptions = parseExemptions(settings.reputation_exemptions);

  // Step A: Retry any previous failed Cloudflare record deletions on SUSPENDED subdomains/records
  let retriedDeletions = 0;
  for (const s of suspendedSubsCleanup) {
    if (!s.cloudflare_id) continue;
    const z = zoneByDomain.get(String(s.domain).toLowerCase());
    if (!z) {
      warnLog(
        `[url-reputation] Skipping retry delete for ${s.full_domain}: root domain "${s.domain}" has no zone_id`,
      );
      continue;
    }
    try {
      await delDns(s.cloudflare_id, z);
      await sb.from("subdomains").update({ cloudflare_id: "" }).eq("id", s.id);
      retriedDeletions += 1;
    } catch (err) {
      if (isCloudflareNotFoundError(err)) {
        await sb.from("subdomains").update({ cloudflare_id: "" }).eq("id", s.id);
      } else {
        warnLog(
          `[url-reputation] Retry delete failed for suspended subdomain ${s.full_domain} (${s.cloudflare_id}): ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }
  }
  for (const r of suspendedRecsCleanup) {
    if (!r.cloudflare_id) continue;
    const z = r.subdomains?.domain
      ? zoneByDomain.get(String(r.subdomains.domain).toLowerCase())
      : undefined;
    if (!z) {
      warnLog(
        `[url-reputation] Skipping retry delete for suspended DNS record ${r.id}: missing zone_id`,
      );
      continue;
    }
    try {
      await delDns(r.cloudflare_id, z);
      await sb.from("dns_records").update({ cloudflare_id: "" }).eq("id", r.id);
      retriedDeletions += 1;
    } catch (err) {
      if (isCloudflareNotFoundError(err)) {
        await sb.from("dns_records").update({ cloudflare_id: "" }).eq("id", r.id);
      } else {
        warnLog(
          `[url-reputation] Retry delete failed for suspended DNS record ${r.id} (${r.cloudflare_id}): ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }
  }

  // Retry failed live-only Cloudflare deletions saved during takedownSubdomainRecords
  const pendingLive = parsePendingCfDeletions(settings.reputation_pending_cf_deletes);
  if (pendingLive.length > 0) {
    const remainingLive: PendingCfDeletion[] = [];
    for (const item of pendingLive) {
      const z = typeof item.zoneId === "string" && item.zoneId.trim() ? item.zoneId.trim() : "";
      if (!z) {
        remainingLive.push(item);
        warnLog(
          `[url-reputation] Skipping retry live CF delete for ${item.fqdn} (${item.cfId}): missing zone_id`,
        );
        continue;
      }
      try {
        await delDns(item.cfId, z);
        retriedDeletions += 1;
      } catch (err) {
        if (!isCloudflareNotFoundError(err)) {
          remainingLive.push(item);
          warnLog(
            `[url-reputation] Retry live CF delete failed for ${item.fqdn} (${item.cfId}): ${err instanceof Error ? err.message : String(err)}`,
          );
        }
      }
    }
    try {
      await updateSettingFn("reputation_pending_cf_deletes", JSON.stringify(remainingLive));
    } catch {}
  }

  type ScanTask =
    | {
        kind: "dns_record";
        rec: (typeof activeRecords)[number];
      }
    | {
        kind: "subdomain";
        sub: (typeof activeSubs)[number];
      };

  const allTasks: ScanTask[] = [];
  const seenTargets = new Set<string>();
  for (const rec of activeRecords) {
    if (!rec.content) continue;
    allTasks.push({ kind: "dns_record", rec });
    if (rec.subdomain_id) {
      seenTargets.add(
        `${rec.subdomain_id}:${String(rec.type).toUpperCase()}:${normalizeTargetHost(String(rec.type), String(rec.content))}`,
      );
    }
  }
  for (const sub of activeSubs) {
    if (!sub.target) continue;
    const subType = String(sub.type || "A").toUpperCase();
    const dedupKey = `${sub.id}:${subType}:${normalizeTargetHost(subType, String(sub.target))}`;
    if (seenTargets.has(dedupKey)) continue;
    allTasks.push({ kind: "subdomain", sub });
  }

  const totalTasks = allTasks.length;
  const rawCursor = Number(settings.reputation_scan_cursor || "0");
  const startOffset =
    totalTasks > maxItems && Number.isFinite(rawCursor) && rawCursor > 0 && rawCursor < totalTasks
      ? rawCursor
      : 0;
  const windowSize = Math.min(totalTasks - startOffset, maxItems);
  const selectedTasks: ScanTask[] = allTasks.slice(startOffset, startOffset + Math.max(0, windowSize));

  let fullPassStartMs = startedAt;
  if (startOffset === 0) {
    try {
      await updateSettingFn("reputation_full_pass_started_at", String(startedAt));
    } catch {}
  } else {
    const persisted = Number(settings.reputation_full_pass_started_at || "");
    if (Number.isFinite(persisted) && persisted > 0) {
      fullPassStartMs = persisted;
    }
  }

  const reputationCache = new Map<string, ReputationMatch>();
  let warnedMissingKey = false;
  async function evaluateCached(type: string, target: string): Promise<ReputationMatch> {
    const key = `${type.toUpperCase()}:${normalizeTargetHost(type, target)}`;
    const cached = reputationCache.get(key);
    if (cached) return cached;

    const result = await checkTargetReputation(target, type, {
      ...deps,
      warnLog: (msg) => {
        if (msg.includes("URLHAUS_AUTH_KEY")) {
          if (warnedMissingKey) return;
          warnedMissingKey = true;
        }
        warnLog(msg);
      },
    });
    if (result.checked) {
      reputationCache.set(key, result);
    }
    return result;
  }

  let scanned = 0;
  let exempted = 0;
  let verifiedClean = 0;
  let unchecked = 0;
  let failed = 0;
  let matches = 0;
  let flaggedForReview = 0;
  let suspendedSubdomains = 0;
  let removedRecords = 0;
  let batchesProcessed = 0;
  let timedOut = false;

  const incidentSummaries: string[] = [];
  const reviewSummaries: string[] = [];
  const suspendedSubIds = new Set<string>();
  const reviewedSubIds = new Set<string>();
  const ownerNotices = new Map<string, { userId: string; fqdn: string; reason: string }>();

  async function processSingleTask(task: ScanTask): Promise<void> {
    const isRec = task.kind === "dns_record";
    const sub = isRec ? task.rec.subdomains : task.sub;
    const type = String(isRec ? task.rec.type : task.sub.type || "A");
    const content = String(isRec ? task.rec.content : task.sub.target || "");
    if (!sub || !content || suspendedSubIds.has(sub.id)) return;

    scanned += 1;

    if (isTargetExempted(exemptions, sub.id, sub.full_domain, type, content)) {
      exempted += 1;
      verifiedClean += 1;
      return;
    }

    const match = await evaluateCached(type, content);
    if (suspendedSubIds.has(sub.id)) return;

    if (match.status === "error") {
      failed += 1;
      return;
    }
    if (!match.checked && !match.malicious) {
      unchecked += 1;
      return;
    }
    if (match.requiresManualReview && !match.malicious) {
      matches += 1;
      if (!reviewedSubIds.has(sub.id)) {
        reviewedSubIds.add(sub.id);
        flaggedForReview += 1;
        await sb.from("abuse_flags").insert({
          subdomain_name: sub.name,
          target_domain: sub.domain,
          user_id: sub.user_id,
          score: 50,
          signals: [{ name: match.provider, points: 50, detail: match.reason || "Shared host / review hit" }],
          verdict: "review_async",
          review_status: "pending",
        });
        await logFn({
          userId: sub.user_id,
          subdomainId: sub.id,
          type: "SECURITY_EVENT",
          description: `Manual review queued for ${sub.full_domain}: ${match.reason}`,
          metadata: {
            fqdn: sub.full_domain,
            provider: match.provider,
            target: content,
            sharedHost: Boolean(match.isSharedHost),
          },
        });
        reviewSummaries.push(`${sub.full_domain} -> ${content} [${match.provider}]`);
      }
      return;
    }
    if (!match.malicious) {
      verifiedClean += 1;
      return;
    }

    matches += 1;
    const shouldSuspendSub = !suspendedSubIds.has(sub.id);
    if (!shouldSuspendSub) return;

    suspendedSubIds.add(sub.id);
    suspendedSubdomains += 1;

    const zoneId = zoneByDomain.get(String(sub.domain).toLowerCase());
    const td = await takedownSubdomainRecords({
      supabase: sb,
      subdomainId: sub.id,
      zoneId,
      deleteDnsRecord: delDns,
      listDnsRecords: listDns,
      getSettings: getSettingsFn,
      updateSetting: updateSettingFn,
      warnLog,
    });
    removedRecords += td.removedRecords;

    await sb.from("abuse_flags").insert({
      subdomain_name: sub.name,
      target_domain: sub.domain,
      user_id: sub.user_id,
      score: 100,
      signals: [{ name: match.provider, points: 100, detail: match.reason || "Online URLhaus match" }],
      verdict: "block",
      review_status: "rejected",
      review_note: `Automated daily URL reputation rescan (${match.provider}): ${match.reason || "confirmed online match"}`,
      reviewed_at: (deps.now?.() ?? new Date()).toISOString(),
    });

    await logFn({
      userId: sub.user_id,
      subdomainId: sub.id,
      type: "SECURITY_EVENT",
      description: `Automated reputation takedown on ${sub.full_domain}: ${match.reason}`,
      metadata: {
        fqdn: sub.full_domain,
        provider: match.provider,
        target: content,
        removedRecords: td.removedRecords,
        failedDeletions: td.failedDeletions,
      },
    });

    incidentSummaries.push(`${sub.full_domain} (${type} -> ${content}) [${match.provider}]`);
    ownerNotices.set(sub.id, {
      userId: sub.user_id,
      fqdn: sub.full_domain,
      reason: match.reason || "Confirmed online URLhaus threat",
    });
  }

  let tasksProcessedInRun = 0;
  for (let i = 0; i < selectedTasks.length; i += batchSize) {
    if (Date.now() - startedAt >= timeBudgetMs) {
      timedOut = true;
      warnLog(
        `[url-reputation] Stopped rescan after ${batchesProcessed} batch(es) to stay within ${timeBudgetMs}ms time budget.`,
      );
      break;
    }

    const batch = selectedTasks.slice(i, i + batchSize);
    batchesProcessed += 1;

    for (let j = 0; j < batch.length; j += concurrency) {
      const slice = batch.slice(j, j + concurrency);
      const settled = await Promise.allSettled(slice.map((t) => processSingleTask(t)));
      tasksProcessedInRun += slice.length;
      for (const s of settled) {
        if (s.status === "rejected") {
          failed += 1;
          warnLog(
            `[url-reputation] Task failed inside batch: ${s.reason instanceof Error ? s.reason.message : String(s.reason)}`,
          );
        }
      }
    }
  }

  const endOffset = startOffset + tasksProcessedInRun;
  const fullPassCompleted = !timedOut && (totalTasks === 0 || endOffset >= totalTasks);
  const nowEnd = Date.now();
  const durationMs = Math.max(1, nowEnd - startedAt);
  const fullPassDurationMs = fullPassCompleted ? Math.max(1, nowEnd - fullPassStartMs) : null;

  const nextCursor = fullPassCompleted ? 0 : endOffset % Math.max(1, totalTasks);
  try {
    await updateSettingFn("reputation_scan_cursor", String(nextCursor));
    if (fullPassCompleted) {
      await updateSettingFn("reputation_last_full_pass_ms", String(fullPassDurationMs));
    }
  } catch {}

  let alertedAdmins = 0;
  if (incidentSummaries.length > 0 || reviewSummaries.length > 0) {
    const admins = await fetchAllPaginated<{ email?: string | null }>(
      (from, to) =>
        sb
          .from("users")
          .select("email, role")
          .in("role", ["ADMIN", "SUPER_ADMIN"])
          .range(from, to),
      queryPageSize,
    );
    const adminEmails = new Set<string>(
      admins
        .map((a) => (a.email || "").trim().toLowerCase())
        .filter(Boolean),
    );
    if (process.env.ADMIN_EMAIL?.trim()) {
      adminEmails.add(process.env.ADMIN_EMAIL.trim().toLowerCase());
    }

    const alertFn =
      deps.sendAdminAlert ??
      ((p) =>
        sendCustomAdminEmail({
          to: p.to,
          subject: p.subject,
          heading: p.heading,
          message: p.message,
          eyebrow: "Security Alert",
          ctaLabel: p.ctaLabel,
          ctaUrl: p.ctaUrl,
          mode: "individual",
        }));

    const parts: string[] = [];
    if (incidentSummaries.length > 0) {
      parts.push(
        `Suspended ${incidentSummaries.length} confirmed malicious target(s):\n${incidentSummaries.map((s) => `- ${s}`).join("\n")}`,
      );
    }
    if (reviewSummaries.length > 0) {
      parts.push(
        `Queued ${reviewSummaries.length} target(s) for manual review (kept active pending review):\n${reviewSummaries.map((s) => `- ${s}`).join("\n")}`,
      );
    }

    for (const email of adminEmails) {
      try {
        await alertFn({
          to: email,
          subject: `[SubDNS Security] Reputation scan: ${incidentSummaries.length} suspended, ${reviewSummaries.length} queued for review`,
          heading: "Daily DNS Reputation Scan Alert",
          message: parts.join("\n\n"),
          ctaLabel: "Review Abuse Flags",
          ctaUrl: "/admin/abuse",
        });
        alertedAdmins += 1;
      } catch {}
    }

    for (const notice of ownerNotices.values()) {
      try {
        const { data: owner } = await sb
          .from("users")
          .select("email")
          .eq("id", notice.userId)
          .maybeSingle();
        if (owner?.email) {
          if (deps.sendOwnerNotice) {
            await deps.sendOwnerNotice(owner.email, notice.fqdn, notice.reason);
          } else {
            await sendNotificationEmail(owner.email, "subdomain_suspended", {
              subdomainName: notice.fqdn,
              fqdn: notice.fqdn,
              reason: notice.reason,
            });
          }
        }
      } catch {}
    }
  }

  return {
    scanned,
    exempted,
    verifiedClean,
    unchecked,
    failed,
    matches,
    flaggedForReview,
    suspendedSubdomains,
    removedRecords,
    retriedDeletions,
    alertedAdmins,
    batchesProcessed,
    timedOut,
    durationMs,
    fullPassCompleted,
    fullPassDurationMs,
  };
}
