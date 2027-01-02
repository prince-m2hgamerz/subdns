import { supabase as defaultSupabase } from "@/lib/supabase";
import { deleteDnsRecord as cfDeleteDnsRecord } from "@/lib/cloudflare";
import { logActivity } from "@/lib/activity";
import { deliverWebhooks } from "@/lib/webhooks";

const DAY_MS = 24 * 60 * 60 * 1000;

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
  now?: () => Date;
}

export async function runStaleRecordsSweep(
  deps: StaleSweepDeps = {},
): Promise<{ checked: number; warned: number; reaped: number }> {
  const sb = deps.supabase ?? defaultSupabase;
  const delDns = deps.deleteDnsRecord ?? cfDeleteDnsRecord;
  const logFn = deps.logActivity ?? logActivity;
  const webhookFn = deps.deliverWebhooks ?? deliverWebhooks;
  const now = deps.now?.() ?? new Date();
  const nowIso = now.toISOString();

  const { data: rows, error } = await sb
    .from("dns_records")
    .select(
      "*, subdomains!inner(id, user_id, name, domain, full_domain, cloudflare_id)",
    )
    .neq("status", "SUSPENDED");

  if (error || !Array.isArray(rows)) {
    return { checked: 0, warned: 0, reaped: 0 };
  }

  const { data: rootDomains } = await sb.from("root_domains").select("domain, zone_id");
  const zoneByDomain = new Map<string, string | undefined>(
    (Array.isArray(rootDomains) ? rootDomains : []).map((r: { domain: string; zone_id?: string | null }) => [
      String(r.domain).toLowerCase(),
      r.zone_id || undefined,
    ]),
  );

  let checked = 0;
  let warned = 0;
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

    if (leaseStatus === "expired" && row.auto_delete_stale) {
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
      continue;
    }

    if ((leaseStatus === "warning" || leaseStatus === "expired") && !row.stale_notified_at) {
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

  return { checked, warned, reaped };
}
