import { isIP } from "node:net";
import { supabase as defaultSupabase } from "@/lib/supabase";
import {
  createDnsRecord as cfCreateDnsRecord,
  deleteDnsRecord as cfDeleteDnsRecord,
} from "@/lib/cloudflare";
import { inspectDnsTargetSafety } from "@/lib/abuse-detection";
import { logActivity } from "@/lib/activity";
import { sendCustomAdminEmail, sendNotificationEmail } from "@/lib/email";
import { getSettings, updateSetting } from "@/lib/settings-store";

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
}

export interface ReputationDeps {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase?: any;
  createDnsRecord?: typeof cfCreateDnsRecord;
  deleteDnsRecord?: typeof cfDeleteDnsRecord;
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
  checkHostReputation?: (target: string, recordType: string) => Promise<Partial<ReputationMatch> & { malicious: boolean; provider: string }>;
  getSettings?: typeof getSettings;
  updateSetting?: typeof updateSetting;
  warnLog?: (msg: string) => void;
  now?: () => Date;
  batchSize?: number;
  concurrency?: number;
  maxItems?: number;
  timeBudgetMs?: number;
}

/**
 * Multi-tenant / shared PaaS hosting suffixes where a host-level reputation hit
 * must trigger manual review rather than automatic subdomain suspension.
 */
const SHARED_HOSTING_SUFFIXES = new Set([
  "github.io",
  "githubusercontent.com",
  "gitlab.io",
  "bitbucket.io",
  "vercel.app",
  "now.sh",
  "netlify.app",
  "pages.dev",
  "workers.dev",
  "r2.dev",
  "trycloudflare.com",
  "herokuapp.com",
  "onrender.com",
  "railway.app",
  "fly.dev",
  "appspot.com",
  "web.app",
  "firebaseapp.com",
  "cloudfront.net",
  "azurewebsites.net",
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

function normalizeTargetHost(type: string, rawContent: string): string {
  const clean = String(rawContent || "").trim().toLowerCase().replace(/\.+$/, "");
  if (type === "MX" || type === "SRV") {
    return clean.split(/\s+/).pop() || clean;
  }
  return clean;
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

    const blHits = Object.entries(data.blacklists || {}).filter(
      ([, v]) => typeof v === "string" && v !== "not listed",
    );
    if (
      data.query_status === "ok" &&
      ((data.urls_count ?? 0) > 0 || blHits.length > 0)
    ) {
      return {
        malicious: true,
        checked: true,
        status: "malicious",
        provider: "urlhaus",
        reason: `Confirmed malicious host on Abuse.ch URLhaus (${data.urls_count ?? 0} URLs, blacklists: ${blHits.map(([k]) => k).join(", ") || "listed"})`,
      };
    }

    return {
      malicious: false,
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
 * Commercial-licensed Google Cloud Web Risk API lookup (replaces non-commercial Safe Browsing).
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
          malicious: true,
          checked: true,
          status: "malicious",
          provider: "google-webrisk",
          reason: `Matched Google Web Risk threat: ${json.threat.threatTypes.join(", ")}`,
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

function applySharedHostPolicy(host: string, hit: ReputationMatch): ReputationMatch {
  if (!hit.malicious) return hit;
  if (!isSharedHostingDomain(host)) return hit;

  return {
    malicious: false,
    checked: true,
    status: "review",
    provider: hit.provider,
    isSharedHost: true,
    requiresManualReview: true,
    reason: `Shared hosting target "${host}" matched ${hit.provider} (${hit.reason || "host match"}); queued for manual review instead of auto-suspending.`,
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
  } catch {}

  const safety = inspectDnsTargetSafety({
    type,
    content: rawTarget,
    blockedDomains,
    blockedIps,
  });
  if (!safety.allowed) {
    return {
      malicious: true,
      checked: true,
      status: "malicious",
      provider: "local-policy",
      reason: safety.reason || "Blocked by SubDNS security policy",
    };
  }

  if (deps.checkHostReputation) {
    try {
      const rawCustom = await deps.checkHostReputation(host, type);
      const custom: ReputationMatch = {
        malicious: Boolean(rawCustom.malicious),
        checked: rawCustom.checked ?? true,
        status:
          rawCustom.status ??
          (rawCustom.malicious ? "malicious" : rawCustom.checked === false ? "error" : "clean"),
        provider: rawCustom.provider || "custom",
        reason: rawCustom.reason,
        warning: rawCustom.warning,
      };
      if (custom.malicious) return applySharedHostPolicy(host, custom);
      return custom;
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
    if (urlhaus.malicious) return applySharedHostPolicy(host, urlhaus);

    const webRisk = await queryGoogleWebRisk(host, warnLog);
    if (webRisk?.malicious) return applySharedHostPolicy(host, webRisk);

    // Never mark a target checked & safe unless at least one configured external feed verified it cleanly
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
 * Reverses a suspension by re-creating Cloudflare DNS records from stored DB metadata
 * and restoring subdomains + child dns_records back to ACTIVE.
 */
export async function restoreSubdomainFromSuspension(
  subdomainId: string,
  deps: Pick<
    ReputationDeps,
    "supabase" | "createDnsRecord" | "logActivity" | "now"
  > & { actorUserId?: string; reason?: string } = {},
): Promise<{ ok: boolean; restoredRecords: number; error?: string }> {
  const sb = deps.supabase ?? defaultSupabase;
  const createDns = deps.createDnsRecord ?? cfCreateDnsRecord;
  const logFn = deps.logActivity ?? logActivity;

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
  const zoneId = rootDomain?.zone_id || undefined;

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

    // Re-provision any other suspended child DNS records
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

    await sb
      .from("abuse_flags")
      .update({
        review_status: "approved",
        reviewer_id: deps.actorUserId ?? null,
        review_note: deps.reason || "Admin restored suspended subdomain",
        reviewed_at: (deps.now?.() ?? new Date()).toISOString(),
      })
      .eq("subdomain_name", sub.name)
      .eq("target_domain", sub.domain)
      .in("review_status", ["pending", "rejected"]);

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
  verifiedClean: number;
  unchecked: number;
  failed: number;
  matches: number;
  flaggedForReview: number;
  suspendedSubdomains: number;
  removedRecords: number;
  alertedAdmins: number;
  batchesProcessed: number;
  timedOut: boolean;
}

export async function runTargetReputationRescan(
  deps: ReputationDeps = {},
): Promise<ReputationScanSummary> {
  const sb = deps.supabase ?? defaultSupabase;
  const delDns = deps.deleteDnsRecord ?? cfDeleteDnsRecord;
  const logFn = deps.logActivity ?? logActivity;
  const warnLog = deps.warnLog ?? ((msg: string) => console.warn(msg));
  const getSettingsFn = deps.getSettings ?? getSettings;
  const updateSettingFn = deps.updateSetting ?? updateSetting;

  const batchSize = Math.max(1, deps.batchSize ?? 25);
  const concurrency = Math.max(1, deps.concurrency ?? 5);
  const maxItems = Math.max(1, deps.maxItems ?? 150);
  const timeBudgetMs = Math.max(100, deps.timeBudgetMs ?? 20_000);
  const startedAt = Date.now();

  const [{ data: activeRecords }, { data: activeSubs }, { data: rootDomains }, settings] =
    await Promise.all([
      sb
        .from("dns_records")
        .select(
          "id, subdomain_id, type, name, content, status, cloudflare_id, subdomains!inner(id, user_id, name, domain, full_domain, status)",
        )
        .eq("status", "ACTIVE")
        .order("id", { ascending: true }),
      sb
        .from("subdomains")
        .select("id, user_id, name, domain, full_domain, type, target, cloudflare_id, status")
        .eq("status", "ACTIVE")
        .order("id", { ascending: true }),
      sb.from("root_domains").select("domain, zone_id"),
      getSettingsFn().catch(() => ({} as Record<string, string>)),
    ]);

  const zoneByDomain = new Map<string, string | undefined>(
    (Array.isArray(rootDomains) ? rootDomains : []).map(
      (r: { domain: string; zone_id?: string | null }) => [
        String(r.domain).toLowerCase(),
        r.zone_id || undefined,
      ],
    ),
  );

  type ScanTask =
    | {
        kind: "dns_record";
        rec: {
          id: string;
          type: string;
          content: string;
          cloudflare_id?: string | null;
          subdomains: {
            id: string;
            user_id: string;
            name: string;
            domain: string;
            full_domain: string;
          };
        };
      }
    | {
        kind: "subdomain";
        sub: {
          id: string;
          user_id: string;
          name: string;
          domain: string;
          full_domain: string;
          type?: string | null;
          target?: string | null;
          cloudflare_id?: string | null;
        };
      };

  const allTasks: ScanTask[] = [];
  const seenTargets = new Set<string>();
  for (const rec of Array.isArray(activeRecords) ? activeRecords : []) {
    if (!rec.content) continue;
    allTasks.push({ kind: "dns_record", rec });
    if (rec.subdomain_id) {
      seenTargets.add(
        `${rec.subdomain_id}:${String(rec.type).toUpperCase()}:${normalizeTargetHost(String(rec.type), String(rec.content))}`,
      );
    }
  }
  for (const sub of Array.isArray(activeSubs) ? activeSubs : []) {
    if (!sub.target) continue;
    const subType = String(sub.type || "A").toUpperCase();
    const dedupKey = `${sub.id}:${subType}:${normalizeTargetHost(subType, String(sub.target))}`;
    if (seenTargets.has(dedupKey)) continue;
    allTasks.push({ kind: "subdomain", sub });
  }

  // Deterministic cursor rotation when total tasks exceed maxItems so cron never times out
  const totalTasks = allTasks.length;
  const rawCursor = Number(settings.reputation_scan_cursor || "0");
  const startOffset =
    totalTasks > maxItems && Number.isFinite(rawCursor) && rawCursor >= 0
      ? rawCursor % totalTasks
      : 0;
  const windowSize = Math.min(totalTasks, maxItems);
  const selectedTasks: ScanTask[] = [];
  for (let i = 0; i < windowSize; i++) {
    selectedTasks.push(allTasks[(startOffset + i) % totalTasks]);
  }
  const nextCursor =
    totalTasks > maxItems ? (startOffset + windowSize) % totalTasks : 0;

  // Deduplicate reputation queries ONLY for conclusive checks; never cache transient lookup errors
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
    if (task.kind === "dns_record") {
      const { rec } = task;
      const sub = rec.subdomains;
      if (!sub || suspendedSubIds.has(sub.id)) return;

      scanned += 1;
      const match = await evaluateCached(String(rec.type), String(rec.content));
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
            signals: [{ name: match.provider, points: 50, detail: match.reason || "Shared host match" }],
            verdict: "review_async",
            review_status: "pending",
          });
          await logFn({
            userId: sub.user_id,
            subdomainId: sub.id,
            type: "SECURITY_EVENT",
            description: `Shared hosting match queued for review on ${sub.full_domain}: ${match.reason}`,
            metadata: { fqdn: sub.full_domain, provider: match.provider, target: rec.content, sharedHost: true },
          });
          reviewSummaries.push(`${sub.full_domain} -> ${rec.content} [${match.provider}, shared host]`);
        }
        return;
      }
      if (!match.malicious) {
        verifiedClean += 1;
        return;
      }

      matches += 1;
      const shouldSuspendSub = !suspendedSubIds.has(sub.id);
      if (shouldSuspendSub) {
        suspendedSubIds.add(sub.id);
        suspendedSubdomains += 1;
      }

      const zoneId = zoneByDomain.get(String(sub.domain).toLowerCase());
      if (rec.cloudflare_id) {
        try {
          await delDns(rec.cloudflare_id, zoneId);
          removedRecords += 1;
        } catch (err) {
          warnLog(`[url-reputation] Failed to remove CF record ${rec.cloudflare_id}: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
      await sb
        .from("dns_records")
        .update({ status: "SUSPENDED", cloudflare_id: "" })
        .eq("id", rec.id);

      if (shouldSuspendSub) {
        await sb
          .from("subdomains")
          .update({
            status: "SUSPENDED",
            ...(rec.cloudflare_id ? { cloudflare_id: "" } : {}),
          })
          .eq("id", sub.id);

        await sb.from("abuse_flags").insert({
          subdomain_name: sub.name,
          target_domain: sub.domain,
          user_id: sub.user_id,
          score: 100,
          signals: [{ name: match.provider, points: 100, detail: match.reason || "Malicious target" }],
          verdict: "block",
          review_status: "rejected",
          review_note: `Automated daily URL reputation rescan (${match.provider}): ${match.reason || "confirmed match"}`,
          reviewed_at: (deps.now?.() ?? new Date()).toISOString(),
        });

        await logFn({
          userId: sub.user_id,
          subdomainId: sub.id,
          type: "SECURITY_EVENT",
          description: `Automated reputation takedown on ${sub.full_domain}: ${match.reason}`,
          metadata: { fqdn: sub.full_domain, provider: match.provider, target: rec.content },
        });

        incidentSummaries.push(`${sub.full_domain} (${rec.type} -> ${rec.content}) [${match.provider}]`);
        ownerNotices.set(sub.id, {
          userId: sub.user_id,
          fqdn: sub.full_domain,
          reason: match.reason || "URL reputation match",
        });
      }
      return;
    }

    const { sub } = task;
    if (!sub.target || suspendedSubIds.has(sub.id)) return;
    scanned += 1;
    const match = await evaluateCached(String(sub.type || "A"), String(sub.target));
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
          signals: [{ name: match.provider, points: 50, detail: match.reason || "Shared host match" }],
          verdict: "review_async",
          review_status: "pending",
        });
        reviewSummaries.push(`${sub.full_domain} -> ${sub.target} [${match.provider}, shared host]`);
      }
      return;
    }
    if (!match.malicious) {
      verifiedClean += 1;
      return;
    }

    matches += 1;
    const zoneId = zoneByDomain.get(String(sub.domain).toLowerCase());
    if (sub.cloudflare_id) {
      try {
        await delDns(sub.cloudflare_id, zoneId);
        removedRecords += 1;
      } catch (err) {
        warnLog(`[url-reputation] Failed to remove primary CF record ${sub.cloudflare_id}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    await sb
      .from("dns_records")
      .update({ status: "SUSPENDED", cloudflare_id: "" })
      .eq("subdomain_id", sub.id);
    await sb
      .from("subdomains")
      .update({ status: "SUSPENDED", cloudflare_id: "" })
      .eq("id", sub.id);
    suspendedSubIds.add(sub.id);
    suspendedSubdomains += 1;

    await sb.from("abuse_flags").insert({
      subdomain_name: sub.name,
      target_domain: sub.domain,
      user_id: sub.user_id,
      score: 100,
      signals: [{ name: match.provider, points: 100, detail: match.reason || "Malicious target" }],
      verdict: "block",
      review_status: "rejected",
      review_note: `Automated daily URL reputation rescan (${match.provider}): ${match.reason || "confirmed match"}`,
      reviewed_at: (deps.now?.() ?? new Date()).toISOString(),
    });

    await logFn({
      userId: sub.user_id,
      subdomainId: sub.id,
      type: "SECURITY_EVENT",
      description: `Automated reputation takedown on ${sub.full_domain}: ${match.reason}`,
      metadata: { fqdn: sub.full_domain, provider: match.provider, target: sub.target },
    });

    incidentSummaries.push(`${sub.full_domain} (${sub.type} -> ${sub.target}) [${match.provider}]`);
    ownerNotices.set(sub.id, {
      userId: sub.user_id,
      fqdn: sub.full_domain,
      reason: match.reason || "URL reputation match",
    });
  }

  for (let i = 0; i < selectedTasks.length; i += batchSize) {
    if (Date.now() - startedAt >= timeBudgetMs) {
      timedOut = true;
      warnLog(`[url-reputation] Stopped rescan after ${batchesProcessed} batch(es) to stay within ${timeBudgetMs}ms time budget.`);
      break;
    }

    const batch = selectedTasks.slice(i, i + batchSize);
    batchesProcessed += 1;

    for (let j = 0; j < batch.length; j += concurrency) {
      const slice = batch.slice(j, j + concurrency);
      const settled = await Promise.allSettled(slice.map((t) => processSingleTask(t)));
      for (const s of settled) {
        if (s.status === "rejected") {
          failed += 1;
          warnLog(`[url-reputation] Task failed inside batch: ${s.reason instanceof Error ? s.reason.message : String(s.reason)}`);
        }
      }
    }
  }

  if (totalTasks > maxItems) {
    try {
      await updateSettingFn("reputation_scan_cursor", String(nextCursor));
    } catch {}
  }

  let alertedAdmins = 0;
  if (incidentSummaries.length > 0 || reviewSummaries.length > 0) {
    const { data: admins } = await sb
      .from("users")
      .select("email, role")
      .in("role", ["ADMIN", "SUPER_ADMIN"]);
    const adminEmails = new Set<string>(
      (Array.isArray(admins) ? admins : [])
        .map((a: { email?: string | null }) => (a.email || "").trim().toLowerCase())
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
        `Queued ${reviewSummaries.length} shared-host target(s) for manual review (kept active pending review):\n${reviewSummaries.map((s) => `- ${s}`).join("\n")}`,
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
            await sendNotificationEmail(owner.email, "account_banned", {
              reason: `Subdomain ${notice.fqdn} suspended by automated URL reputation scan: ${notice.reason}`,
            });
          }
        }
      } catch {}
    }
  }

  return {
    scanned,
    verifiedClean,
    unchecked,
    failed,
    matches,
    flaggedForReview,
    suspendedSubdomains,
    removedRecords,
    alertedAdmins,
    batchesProcessed,
    timedOut,
  };
}
