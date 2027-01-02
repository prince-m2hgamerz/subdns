import { resolveOwnedSubdomainTarget, normalizeDnsName } from "./dns-validation";

export interface DnsConflictCandidate {
  id?: string;
  type: string;
  name: string;
  content: string;
  cloudflareId?: string | null;
  cloudflare_id?: string | null;
  managedBySubdns?: boolean;
  managed_by_subdns?: boolean;
}

export interface DetectedDnsConflict {
  id: string | null;
  type: string;
  name: string;
  fqdn: string;
  content: string;
  cloudflareId: string | null;
  managedBySubdns: boolean;
  canDeleteViaSubdns: boolean;
}

/**
 * Finds RFC 1034 CNAME exclusivity conflicts at the target FQDN.
 * - Creating/editing a CNAME conflicts with ANY other record at that exact FQDN.
 * - Creating/editing a non-CNAME record conflicts with an existing CNAME at that exact FQDN.
 */
export function findCnameConflicts(params: {
  proposedType: string;
  targetName: string;
  subdomainName: string;
  rootDomain: string;
  records: DnsConflictCandidate[];
  excludeRecordId?: string;
  excludeCloudflareId?: string;
}): DetectedDnsConflict[] {
  const proposedUpper = String(params.proposedType || "").trim().toUpperCase();
  const targetRes = resolveOwnedSubdomainTarget(
    params.targetName,
    params.subdomainName,
    params.rootDomain,
  );
  if (!targetRes.ok) return [];

  const targetFqdn = targetRes.fqdn;
  const conflicts: DetectedDnsConflict[] = [];
  const seenKeys = new Set<string>();

  for (const rec of params.records) {
    if (!rec || !rec.type) continue;
    if (params.excludeRecordId && rec.id && rec.id === params.excludeRecordId) continue;
    const cfId = rec.cloudflareId ?? rec.cloudflare_id ?? null;
    if (params.excludeCloudflareId && cfId && cfId === params.excludeCloudflareId) continue;

    const recType = String(rec.type).trim().toUpperCase();
    const isConflict =
      proposedUpper === "CNAME" ? true : recType === "CNAME";
    if (!isConflict) continue;

    const resolved = resolveOwnedSubdomainTarget(
      rec.name,
      params.subdomainName,
      params.rootDomain,
    );
    const recFqdn = resolved.ok
      ? resolved.fqdn
      : normalizeDnsName(rec.name);

    if (recFqdn !== targetFqdn) continue;

    const dedupeKey = cfId
      ? `cf:${String(cfId)}:${recType}`
      : `db:${rec.id || ""}:${recType}:${recFqdn}:${rec.content}`;
    if (seenKeys.has(dedupeKey)) continue;
    seenKeys.add(dedupeKey);

    const managed =
      rec.managedBySubdns !== undefined
        ? Boolean(rec.managedBySubdns)
        : rec.managed_by_subdns !== false;

    conflicts.push({
      id: rec.id ?? null,
      type: recType,
      name: rec.name,
      fqdn: recFqdn,
      content: rec.content,
      cloudflareId: cfId ? String(cfId) : null,
      managedBySubdns: managed,
      canDeleteViaSubdns: Boolean(rec.id && managed),
    });
  }

  return conflicts;
}

export function buildCnameConflictResponsePayload(params: {
  proposedType: string;
  fqdn: string;
  subdomainName: string;
  rootDomain: string;
  conflicts: DetectedDnsConflict[];
}) {
  const proposedUpper = String(params.proposedType || "").trim().toUpperCase();
  const baseFqdn = `${normalizeDnsName(params.subdomainName)}.${normalizeDnsName(params.rootDomain)}`;
  const isAtApex = normalizeDnsName(params.fqdn) === baseFqdn;
  const conflictTypes = Array.from(new Set(params.conflicts.map((c) => c.type))).join(", ");
  const suggestedChild = proposedUpper === "CNAME" ? "www" : "send";

  const error =
    proposedUpper === "CNAME"
      ? `Cannot add a CNAME at ${params.fqdn} while ${conflictTypes || "another"} record exists there. Remove the conflicting record first or use a child name like "${suggestedChild}".`
      : `Cannot add ${proposedUpper} at ${params.fqdn} because a CNAME already occupies that exact name. Remove the CNAME first or use a child name like "${suggestedChild}".`;

  const plainExplanation =
    proposedUpper === "CNAME"
      ? `A CNAME turns ${params.fqdn} into an alias of another host, so DNS rules do not allow any other record (${conflictTypes || "A, AAAA, TXT, or MX"}) at the exact same hostname.`
      : `${params.fqdn} is currently a CNAME alias. DNS rules do not allow other records (${proposedUpper}) at the exact same hostname as a CNAME.`;

  const resolutionOptions = [
    params.conflicts.some((c) => c.canDeleteViaSubdns)
      ? `Remove the conflicting ${conflictTypes || "DNS"} record(s) listed below, then save your ${proposedUpper} record.`
      : `Delete the existing ${conflictTypes || "DNS"} record in DNS Records first, then save your ${proposedUpper} record.`,
    isAtApex
      ? `Or place this ${proposedUpper} record on a child name such as "${suggestedChild}" (${suggestedChild}.${baseFqdn}) so ${baseFqdn} keeps its current records.`
      : `Or choose a different child hostname that does not already have conflicting records.`,
  ];

  return {
    error,
    code: "CNAME_CONFLICT" as const,
    plainExplanation,
    resolutionOptions,
    suggestedChild,
    conflicts: params.conflicts,
  };
}
