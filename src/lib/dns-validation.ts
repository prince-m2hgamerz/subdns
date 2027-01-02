const DNS_LABEL_REGEX = /^[a-z0-9_](?:[a-z0-9_-]{0,61}[a-z0-9_])?$/;

export function normalizeDnsName(value: string): string {
  return value.trim().toLowerCase().replace(/\.+$/, "");
}

export function isValidCanonicalFqdn(
  value: string,
  options?: { allowWildcard?: boolean },
): boolean {
  const clean = normalizeDnsName(value);
  if (!clean || clean.length > 253) return false;
  if (/[\s/\\@]|(\.\.)/.test(clean)) return false;

  const labels = clean.split(".");
  if (labels.length < 2) return false;

  return labels.every((label, index) => {
    if (options?.allowWildcard && index === 0 && label === "*") {
      return true;
    }
    if (!label || label.length > 63) return false;
    return DNS_LABEL_REGEX.test(label);
  });
}

export function isCanonicalHostWithinBoundary(
  candidateFqdn: string,
  baseFqdn: string,
  options?: { allowExact?: boolean; allowChildren?: boolean },
): boolean {
  const candidate = normalizeDnsName(candidateFqdn);
  const base = normalizeDnsName(baseFqdn);
  if (!candidate || !base) return false;

  const allowExact = options?.allowExact !== false;
  const allowChildren = options?.allowChildren !== false;

  if (candidate === base) return allowExact;
  if (!allowChildren) return false;
  return candidate.endsWith(`.${base}`);
}

export type OwnedHostResolution =
  | { ok: true; relativeName: string; fqdn: string }
  | { ok: false; error: string; status: 400 | 403 };

/**
 * Validates that a caller-supplied DNS record `name` stays strictly within
 * the owned `<subdomainName>.<rootDomain>` boundary (exact apex or valid child labels).
 * Prevents sibling subdomain writes, root-zone (`@` / `rootDomain`) writes, and prefix lookalikes.
 */
export function resolveOwnedSubdomainTarget(
  requestedName: string | undefined | null,
  subdomainName: string,
  rootDomain: string,
): OwnedHostResolution {
  const sub = normalizeDnsName(subdomainName);
  const root = normalizeDnsName(rootDomain);
  const baseFqdn = `${sub}.${root}`;

  if (requestedName === undefined || requestedName === null || !requestedName.trim()) {
    return { ok: true, relativeName: sub, fqdn: baseFqdn };
  }

  const raw = requestedName.trim().toLowerCase();
  if (
    raw === "@" ||
    raw.includes("*") ||
    raw.includes("/") ||
    raw.includes("\\") ||
    raw.includes("..") ||
    /\s/.test(raw)
  ) {
    return {
      ok: false,
      error: "Invalid DNS record name: wildcards, '@', whitespace, and path characters are not allowed.",
      status: 400,
    };
  }

  const clean = normalizeDnsName(raw);
  if (!clean) {
    return { ok: true, relativeName: sub, fqdn: baseFqdn };
  }

  if (clean === root) {
    return {
      ok: false,
      error: `Unauthorized DNS target "${clean}": root domain modifications are not permitted.`,
      status: 403,
    };
  }

  let relativeName: string;
  let fqdn: string;

  if (clean === sub || clean === baseFqdn) {
    relativeName = sub;
    fqdn = baseFqdn;
  } else if (clean.endsWith(`.${baseFqdn}`)) {
    relativeName = clean.slice(0, -(root.length + 1));
    fqdn = clean;
  } else if (clean.endsWith(`.${sub}`)) {
    relativeName = clean;
    fqdn = `${clean}.${root}`;
  } else if (!clean.includes(".")) {
    // Single relative child label (e.g. "www", "_verify") nests strictly under owned subdomain
    relativeName = `${clean}.${sub}`;
    fqdn = `${relativeName}.${root}`;
  } else {
    return {
      ok: false,
      error: `DNS record name "${clean}" is outside your owned subdomain "${baseFqdn}".`,
      status: 403,
    };
  }

  if (!isValidCanonicalFqdn(fqdn)) {
    return {
      ok: false,
      error: `Invalid DNS hostname labels in "${fqdn}".`,
      status: 400,
    };
  }

  return { ok: true, relativeName, fqdn };
}
