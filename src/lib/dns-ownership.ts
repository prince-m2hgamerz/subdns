export type RecordOwnershipStatus = "owned" | "unmanaged" | "none";

export interface TrackedRecordRef {
  id: string;
  cloudflare_id?: string | null;
  managed_by_subdns?: boolean | null;
}

/**
 * Determines whether an existing Cloudflare DNS record is owned and tracked by SubDNS
 * rather than silently overwriting a hand-created Cloudflare record with the same name.
 */
export function classifyCloudflareRecordOwnership(params: {
  cfRecordId?: string | null;
  subdomainCloudflareId?: string | null;
  trackedRows?: TrackedRecordRef[] | null;
}): RecordOwnershipStatus {
  const cfId = params.cfRecordId?.trim();
  if (!cfId) return "none";

  if (params.subdomainCloudflareId && params.subdomainCloudflareId === cfId) {
    return "owned";
  }

  const rows = params.trackedRows || [];
  const matched = rows.find((r) => r.cloudflare_id === cfId);
  if (matched && matched.managed_by_subdns !== false) {
    return "owned";
  }

  return "unmanaged";
}

export interface LeaseInput {
  leaseHours?: number | null;
  leaseDays?: number | null;
  staleWarnDays?: number | null;
  autoDeleteStale?: boolean;
  clearLease?: boolean;
}

export function computeLeaseUpdateFields(
  input: LeaseInput,
  now: Date = new Date(),
): Record<string, unknown> {
  const fields: Record<string, unknown> = {
    last_seen_at: now.toISOString(),
    stale_notified_at: null,
    pre_delete_notified_at: null,
  };

  if (input.clearLease) {
    fields.lease_expires_at = null;
    fields.auto_delete_stale = false;
    return fields;
  }

  const rawHours =
    typeof input.leaseHours === "number" && Number.isFinite(input.leaseHours) && input.leaseHours > 0
      ? Math.min(input.leaseHours, 24 * 365)
      : typeof input.leaseDays === "number" && Number.isFinite(input.leaseDays) && input.leaseDays > 0
        ? Math.min(input.leaseDays * 24, 24 * 365)
        : null;

  if (rawHours !== null) {
    fields.lease_expires_at = new Date(now.getTime() + rawHours * 3600 * 1000).toISOString();
  }

  if (
    typeof input.staleWarnDays === "number" &&
    Number.isFinite(input.staleWarnDays) &&
    input.staleWarnDays >= 1 &&
    input.staleWarnDays <= 365
  ) {
    fields.stale_warn_days = Math.floor(input.staleWarnDays);
  }

  if (typeof input.autoDeleteStale === "boolean") {
    fields.auto_delete_stale = input.autoDeleteStale;
  }

  return fields;
}

export interface DnsDryRunDiffResult {
  dryRun: true;
  action: "create" | "update" | "unchanged" | "blocked_unmanaged" | "adopt_and_update";
  ownershipStatus: RecordOwnershipStatus;
  fqdn: string;
  type: string;
  before: {
    cloudflareId?: string | null;
    content?: string | null;
    ttl?: number | null;
    proxied?: boolean | null;
  } | null;
  after: {
    content: string;
    ttl?: number | null;
    proxied?: boolean | null;
    leaseExpiresAt?: string | null;
  };
  warnings: string[];
}

export function buildDnsDryRunDiff(params: {
  action: DnsDryRunDiffResult["action"];
  ownershipStatus: RecordOwnershipStatus;
  fqdn: string;
  type: string;
  before: DnsDryRunDiffResult["before"];
  after: DnsDryRunDiffResult["after"];
  warnings?: string[];
}): DnsDryRunDiffResult {
  return {
    dryRun: true,
    action: params.action,
    ownershipStatus: params.ownershipStatus,
    fqdn: params.fqdn,
    type: params.type,
    before: params.before,
    after: params.after,
    warnings: params.warnings ?? [],
  };
}
