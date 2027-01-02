import { supabase as defaultSupabase } from "@/lib/supabase";
import { deleteDnsRecord as cfDeleteDnsRecord } from "@/lib/cloudflare";
import { logActivity } from "@/lib/activity";
import { deliverWebhooks } from "@/lib/webhooks";
import { sendNotificationEmail } from "@/lib/email";

const DAY_MS = 24 * 60 * 60 * 1000;
export const PRE_DELETE_NOTICE_MS = 72 * 60 * 60 * 1000; // 72 hours mandatory notice before opt-in auto-delete

export type RecordLeaseStatus = "fresh" | "warning" | "expired" | "permanent";

export interface LeaseAwareDnsRecord {
  id: string;
  subdomain_id: string;
  type: string;
  name: string;
  content: string;
  ttl: number;
  proxied: boolean;
  status: string;
  cloudflare_id: string | null;
  managed_by_subdns?: boolean | null;
  adopted_at?: string | null;
  last_seen_at?: string | null;
  lease_expires_at?: string | null;
  stale_warn_days?: number | null;
  auto_delete_stale?: boolean | null;
  stale_notified_at?: string | null;
  pre_delete_notified_at?: string | null;
  created_at?: string;
}

export function classifyRecordLeaseStatus(
  rec: LeaseAwareDnsRecord,
  now: Date = new Date(),
): RecordLeaseStatus {
  const nowMs = now.getTime();
  if (rec.lease_expires_at) {
    const expMs = new Date(rec.lease_expires_at).getTime();
    if (Number.isFinite(expMs)) {
      if (expMs <= nowMs) return "expired";
      if (expMs - nowMs <= DAY_MS) return "warning";
    }
  }

  if (typeof rec.stale_warn_days === "number" && rec.stale_warn_days > 0) {
    const refIso = rec.last_seen_at || rec.created_at;
    if (refIso) {
      const refMs = new Date(refIso).getTime();
      if (Number.isFinite(refMs) && nowMs - refMs >= rec.stale_warn_days * DAY_MS) {
        return "warning";
      }
    }
  }

  if (rec.lease_expires_at || rec.stale_warn_days) {
    return "fresh";
  }

  return "permanent";
}

export interface StaleSweepDeps {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase?: any;
  deleteDnsRecord?: typeof cfDeleteDnsRecord;
  logActivity?: typeof logActivity;
  deliverWebhooks?: typeof deliverWebhooks;
  sendNotificationEmail?: typeof sendNotificationEmail;
  now?: () => Date;
  queryPageSize?: number;
}

async function fetchAllPaginated<T>(
  fetchPage: (from: number, to: number) => Promise<{ data: T[] | null; error?: unknown }>,
  pageSize = 200,
): Promise<{ data: T[]; error: unknown | null }> {
  const size = Math.max(1, pageSize);
  const all: T[] = [];
  let from = 0;
  while (true) {
    const { data, error } = await fetchPage(from, from + size - 1);
    if (error) return { data: all, error };
    if (!Array.isArray(data) || data.length === 0) break;
    all.push(...data);
    if (data.length < size) break;
    from += size;
  }
  return { data: all, error: null };
}

export async function runStaleRecordsSweep(
  deps: StaleSweepDeps = {},
): Promise<{ checked: number; warned: number; preDeleteWarned: number; reaped: number }> {
  const sb = deps.supabase ?? defaultSupabase;
  const delDns = deps.deleteDnsRecord ?? cfDeleteDnsRecord;
  const logFn = deps.logActivity ?? logActivity;
  const webhookFn = deps.deliverWebhooks ?? deliverWebhooks;
  const emailFn = deps.sendNotificationEmail ?? sendNotificationEmail;
  const now = deps.now?.() ?? new Date();
  const nowIso = now.toISOString();
  const pageSize = Math.max(1, deps.queryPageSize ?? 200);

  type SweptRecord = LeaseAwareDnsRecord & {
    subdomains?: {
      id: string;
      user_id: string;
      name: string;
      domain: string;
      full_domain: string;
      cloudflare_id?: string | null;
    };
  };

  const { data: rows, error } = await fetchAllPaginated<SweptRecord>(
    (from, to) =>
      sb
        .from("dns_records")
        .select(
          "*, subdomains!inner(id, user_id, name, domain, full_domain, cloudflare_id)",
        )
        .neq("status", "SUSPENDED")
        .order("id", { ascending: true })
        .range(from, to),
    pageSize,
  );

  if (error) {
    return { checked: 0, warned: 0, preDeleteWarned: 0, reaped: 0 };
  }

  const { data: rootDomains } = await fetchAllPaginated<{ domain: string; zone_id?: string | null }>(
    (from, to) =>
      sb
        .from("root_domains")
        .select("domain, zone_id")
        .order("domain", { ascending: true })
        .range(from, to),
    pageSize,
  );
  const zoneByDomain = new Map<string, string | undefined>(
    rootDomains.map((r) => [String(r.domain).toLowerCase(), r.zone_id || undefined]),
  );

  const ownerEmailCache = new Map<string, string | null>();
  async function getOwnerEmail(uid: string): Promise<string | null> {
    if (ownerEmailCache.has(uid)) return ownerEmailCache.get(uid)!;
    const { data: u } = await sb.from("users").select("email").eq("id", uid).maybeSingle();
    const em = u?.email ? String(u.email) : null;
    ownerEmailCache.set(uid, em);
    return em;
  }

  let checked = 0;
  let warned = 0;
  let preDeleteWarned = 0;
  let reaped = 0;

  for (const row of rows as Array<
    LeaseAwareDnsRecord & {
      subdomains?: {
        id: string;
        user_id: string;
        name: string;
        domain: string;
        full_domain: string;
        cloudflare_id?: string | null;
      };
    }
  >) {
    if (row.managed_by_subdns === false) continue;
    if (!row.lease_expires_at && !row.stale_warn_days) continue;

    checked += 1;
    const leaseStatus = classifyRecordLeaseStatus(row, now);
    const sub = row.subdomains;
    if (!sub) continue;

    const zoneId = zoneByDomain.get(String(sub.domain).toLowerCase());
    const fqdn =
      row.name === sub.name || row.name === sub.full_domain
        ? sub.full_domain
        : `${row.name}.${sub.domain}`;

    // Stage 1: Send stale heartbeat email + webhook once when record turns stale
    if ((leaseStatus === "warning" || leaseStatus === "expired") && !row.stale_notified_at) {
      const ownerEmail = await getOwnerEmail(sub.user_id);
      let staleEmailSent = false;
      if (ownerEmail) {
        try {
          staleEmailSent = Boolean(
            await emailFn(
              ownerEmail,
              "dns_stale_warning",
              {
                fqdn,
                subdomainName: sub.full_domain,
                recordType: row.type,
                content: row.content,
                lastSeenAt: row.last_seen_at || "Unknown",
                leaseExpiresAt: row.lease_expires_at || "Not set",
              },
              { recipientUserId: sub.user_id, mode: "notification" },
            ),
          );
        } catch (err) {
          console.warn(
            `[stale-records] Failed sending dns_stale_warning for ${fqdn}:`,
            err instanceof Error ? err.message : String(err),
          );
          staleEmailSent = false;
        }
      }

      if (staleEmailSent) {
        await sb
          .from("dns_records")
          .update({ stale_notified_at: nowIso })
          .eq("id", row.id);

        await logFn({
          userId: sub.user_id,
          subdomainId: sub.id,
          type: "DNS_LEASE_WARNED",
          description: `Stale heartbeat warning for ${fqdn} (${row.type})`,
          metadata: {
            recordId: row.id,
            fqdn,
            type: row.type,
            lastSeenAt: row.last_seen_at,
            leaseExpiresAt: row.lease_expires_at,
            status: leaseStatus,
          },
        });

        await webhookFn(sub.user_id, "dns.stale_warning", {
          recordId: row.id,
          subdomainId: sub.id,
          fqdn,
          type: row.type,
          content: row.content,
          lastSeenAt: row.last_seen_at,
          leaseExpiresAt: row.lease_expires_at,
          leaseStatus,
        });

        warned += 1;
      }
    }

    // Opt-in gate: never auto-delete unless auto_delete_stale is explicitly true
    if (!row.auto_delete_stale) {
      continue;
    }

    const expMs = row.lease_expires_at ? new Date(row.lease_expires_at).getTime() : NaN;
    const within24hOfExpiry =
      Number.isFinite(expMs) && expMs - now.getTime() <= DAY_MS;

    // Stage 2: Send pre-auto-delete warning email FIRST when expired or within 24h of expiry;
    // only mark pre_delete_notified_at if email delivery succeeded.
    if ((leaseStatus === "expired" || within24hOfExpiry) && !row.pre_delete_notified_at) {
      const ownerEmail = await getOwnerEmail(sub.user_id);
      if (!ownerEmail) {
        console.warn(
          `[stale-records] Cannot send pre-delete warning for ${fqdn}: owner email missing; auto-delete blocked.`,
        );
        continue;
      }

      let preDeleteSent = false;
      try {
        preDeleteSent = Boolean(
          await emailFn(
            ownerEmail,
            "dns_auto_delete_warning",
            {
              fqdn,
              subdomainName: sub.full_domain,
              recordType: row.type,
              content: row.content,
              lastSeenAt: row.last_seen_at || "Unknown",
              leaseExpiresAt: row.lease_expires_at || "Expired",
            },
            { recipientUserId: sub.user_id, mode: "notification" },
          ),
        );
      } catch (err) {
        console.warn(
          `[stale-records] Failed sending dns_auto_delete_warning for ${fqdn}; auto-delete withheld:`,
          err instanceof Error ? err.message : String(err),
        );
        preDeleteSent = false;
      }

      if (!preDeleteSent) {
        console.warn(
          `[stale-records] dns_auto_delete_warning delivery did not succeed for ${fqdn}; pre_delete_notified_at not set.`,
        );
        continue;
      }

      await sb
        .from("dns_records")
        .update({ pre_delete_notified_at: nowIso })
        .eq("id", row.id);

      preDeleteWarned += 1;
      // Mandatory 72h cooling-off window after successful pre-delete email before deletion can run
      continue;
    }

    // Stage 3: Delete ONLY when expired AND pre-delete email succeeded >= 72 hours earlier
    const preNotifiedMs = row.pre_delete_notified_at
      ? new Date(row.pre_delete_notified_at).getTime()
      : NaN;
    const noticeAgeMs = Number.isFinite(preNotifiedMs) ? now.getTime() - preNotifiedMs : -1;

    if (leaseStatus === "expired" && noticeAgeMs >= PRE_DELETE_NOTICE_MS) {
      if (row.cloudflare_id && !zoneId) {
        console.warn(
          `[stale-records] Refusing auto-delete for ${fqdn}: root domain "${sub.domain}" has no zone_id`,
        );
        continue;
      }
      if (row.cloudflare_id) {
        try {
          await delDns(row.cloudflare_id, zoneId);
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          if (!/record does not exist|not found/i.test(msg)) {
            continue;
          }
        }
      }

      await sb.from("dns_records").delete().eq("id", row.id);
      if (sub.cloudflare_id && sub.cloudflare_id === row.cloudflare_id) {
        await sb.from("subdomains").update({ cloudflare_id: "" }).eq("id", sub.id);
      }

      await logFn({
        userId: sub.user_id,
        subdomainId: sub.id,
        type: "DNS_LEASE_EXPIRED",
        description: `Auto-reaped expired DNS lease for ${fqdn} (${row.type})`,
        metadata: {
          recordId: row.id,
          fqdn,
          type: row.type,
          content: row.content,
          leaseExpiresAt: row.lease_expires_at,
          lastSeenAt: row.last_seen_at,
        },
      });

      await webhookFn(sub.user_id, "dns.lease_expired", {
        recordId: row.id,
        subdomainId: sub.id,
        fqdn,
        type: row.type,
        content: row.content,
        leaseExpiresAt: row.lease_expires_at,
      });

      reaped += 1;
    }
  }

  return { checked, warned, preDeleteWarned, reaped };
}
