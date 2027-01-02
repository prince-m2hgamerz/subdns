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

const TXT_ENCODER = new TextEncoder();

export function utf8ByteLength(value: string): number {
  return TXT_ENCODER.encode(value).length;
}

export function isValidIpv4(value: string): boolean {
  const trimmed = value.trim();
  const parts = trimmed.split(".");
  if (parts.length !== 4) return false;
  return parts.every((p) => /^(0|[1-9]\d{0,2})$/.test(p) && Number(p) >= 0 && Number(p) <= 255);
}

export function isValidIpv6(value: string): boolean {
  const ip = value.trim().replace(/^\[|\]$/g, "").toLowerCase();
  if (!ip || !ip.includes(":")) return false;
  if (/[^0-9a-f:.]/.test(ip)) return false;

  const doubleColonParts = ip.split("::");
  if (doubleColonParts.length > 2) return false;

  const expandSide = (side: string, allowIpv4Tail: boolean): number | null => {
    if (!side) return 0;
    const tokens = side.split(":");
    let count = 0;
    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i];
      if (tok.includes(".")) {
        if (!allowIpv4Tail || i !== tokens.length - 1 || !isValidIpv4(tok)) {
          return null;
        }
        count += 2;
      } else if (/^[0-9a-f]{1,4}$/.test(tok)) {
        count += 1;
      } else {
        return null;
      }
    }
    return count;
  };

  if (doubleColonParts.length === 2) {
    const leftCount = expandSide(doubleColonParts[0], false);
    const rightCount = expandSide(doubleColonParts[1], true);
    if (leftCount === null || rightCount === null) return false;
    return leftCount + rightCount < 8;
  }

  const totalGroups = expandSide(ip, true);
  return totalGroups === 8;
}

/**
 * Validates DNS hostname targets (CNAME, MX, NS, SRV, HTTPS, SVCB, PTR, NAPTR).
 * Allows underscores (e.g. `_domainkey`, `_sip`) and an optional single trailing dot (`.`).
 */
export function isValidDnsHostnameTarget(
  value: string,
  options?: { allowSingleLabel?: boolean },
): boolean {
  const trimmed = value.trim();
  if (!trimmed || /[\s/\\@*]|\.\./.test(trimmed)) return false;

  // Reject bare IPv4/IPv6 literals as hostname targets
  if (isValidIpv4(trimmed) || isValidIpv6(trimmed) || trimmed.includes(":")) {
    return false;
  }

  // Allow optional single trailing dot
  const clean = trimmed.endsWith(".") ? trimmed.slice(0, -1) : trimmed;
  if (!clean || clean.length > 253) return false;

  const labels = clean.toLowerCase().split(".");
  if (!options?.allowSingleLabel && labels.length < 2) return false;

  return labels.every((label) => {
    if (!label || label.length > 63) return false;
    return DNS_LABEL_REGEX.test(label);
  });
}

/**
 * Parses Cloudflare-style quoted TXT segments (`"chunk1" "chunk2"`).
 * Returns null if the string is not formatted as multiple quoted segments.
 */
export function parseQuotedTxtSegments(value: string): string[] | null {
  const trimmed = value.trim();
  if (!trimmed.startsWith('"') || !trimmed.endsWith('"')) return null;

  const segments: string[] = [];
  let i = 0;
  while (i < trimmed.length) {
    while (i < trimmed.length && /\s/.test(trimmed[i])) i++;
    if (i >= trimmed.length) break;
    if (trimmed[i] !== '"') return null;
    i++;
    let current = "";
    let closed = false;
    while (i < trimmed.length) {
      const ch = trimmed[i];
      if (ch === "\\" && i + 1 < trimmed.length) {
        current += trimmed[i + 1];
        i += 2;
        continue;
      }
      if (ch === '"') {
        closed = true;
        i++;
        break;
      }
      current += ch;
      i++;
    }
    if (!closed) return null;
    segments.push(current);
  }
  return segments.length > 0 ? segments : null;
}

/**
 * Splits arbitrary TXT text into UTF-8 byte-safe strings of up to 255 bytes each.
 */
export function splitTxtInto255ByteChunks(value: string): string[] {
  const existingSegments = parseQuotedTxtSegments(value);
  if (
    existingSegments &&
    existingSegments.length > 1 &&
    existingSegments.every((seg) => utf8ByteLength(seg) <= 255)
  ) {
    return existingSegments;
  }

  const normalized =
    existingSegments && existingSegments.length === 1
      ? existingSegments[0]
      : value;

  if (!normalized) return [];

  const chunks: string[] = [];
  let current = "";
  let currentBytes = 0;

  for (const ch of normalized) {
    const chBytes = TXT_ENCODER.encode(ch).length;
    if (currentBytes + chBytes > 255) {
      chunks.push(current);
      current = ch;
      currentBytes = chBytes;
    } else {
      current += ch;
      currentBytes += chBytes;
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

function escapeTxtChunk(chunk: string): string {
  return chunk.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

/**
 * Formats TXT record content for Cloudflare:
 * - Values <= 255 UTF-8 bytes remain a single string (unless already multi-quoted)
 * - Longer values are split into quoted <= 255-byte strings (`"part1" "part2"`)
 */
export function formatTxtForCloudflare(rawValue: string): string {
  const trimmed = rawValue.trim();
  const existingSegments = parseQuotedTxtSegments(trimmed);
  if (
    existingSegments &&
    existingSegments.every((seg) => utf8ByteLength(seg) <= 255)
  ) {
    if (existingSegments.length === 1) {
      return existingSegments[0];
    }
    return existingSegments.map((seg) => `"${escapeTxtChunk(seg)}"`).join(" ");
  }

  if (utf8ByteLength(trimmed) <= 255) {
    return trimmed;
  }

  const chunks = splitTxtInto255ByteChunks(trimmed);
  return chunks.map((chunk) => `"${escapeTxtChunk(chunk)}"`).join(" ");
}

export function unformatTxtFromCloudflare(storedValue: string): string {
  const segments = parseQuotedTxtSegments(storedValue);
  if (!segments) return storedValue;
  return segments.join("");
}

export function parseSrvValue(
  rawValue: string,
  fallbackPriority?: number | null,
):
  | {
      ok: true;
      priority: number;
      weight: number;
      port: number;
      target: string;
      formatted: string;
    }
  | { ok: false; error: string } {
  const parts = rawValue.trim().split(/\s+/).filter(Boolean);
  let prioStr: string;
  let weightStr: string;
  let portStr: string;
  let targetRaw: string;

  if (parts.length === 4) {
    [prioStr, weightStr, portStr, targetRaw] = parts;
  } else if (parts.length === 3 && fallbackPriority !== undefined && fallbackPriority !== null) {
    prioStr = String(fallbackPriority);
    [weightStr, portStr, targetRaw] = parts;
  } else {
    return { ok: false, error: "SRV record must specify priority, weight, port, and target" };
  }

  if (!/^\d+$/.test(prioStr) || !/^\d+$/.test(weightStr) || !/^\d+$/.test(portStr)) {
    return { ok: false, error: "SRV priority, weight, and port must be whole numbers" };
  }

  const priority = Number(prioStr);
  const weight = Number(weightStr);
  const port = Number(portStr);

  if (priority < 0 || priority > 65535) {
    return { ok: false, error: "SRV priority must be between 0 and 65535" };
  }
  if (weight < 0 || weight > 65535) {
    return { ok: false, error: "SRV weight must be between 0 and 65535" };
  }
  if (port < 1 || port > 65535) {
    return { ok: false, error: "SRV port must be between 1 and 65535" };
  }

  const targetClean = targetRaw.trim();
  if (targetClean !== "." && !isValidDnsHostnameTarget(targetClean)) {
    return { ok: false, error: "SRV target must be a valid hostname" };
  }

  return {
    ok: true,
    priority,
    weight,
    port,
    target: targetClean,
    formatted: `${priority} ${weight} ${port} ${targetClean}`,
  };
}

export function parseCaaValue(rawValue: string):
  | {
      ok: true;
      flags: number;
      tag: "issue" | "issuewild" | "iodef";
      value: string;
      formatted: string;
    }
  | { ok: false; error: string } {
  const match = rawValue.trim().match(/^(\d+)\s+(issue|issuewild|iodef)\s+(?:"([^"]*)"|(\S+))$/i);
  if (!match) {
    return { ok: false, error: 'CAA record format: <flags> <issue|issuewild|iodef> "<value>"' };
  }

  const flags = Number(match[1]);
  if (!Number.isInteger(flags) || flags < 0 || flags > 255) {
    return { ok: false, error: "CAA flags must be between 0 and 255" };
  }

  const tag = match[2].toLowerCase() as "issue" | "issuewild" | "iodef";
  const value = (match[3] ?? match[4] ?? "").trim();
  if (!value) {
    return { ok: false, error: "CAA value cannot be empty" };
  }
  if ((tag === "issue" || tag === "issuewild") && value !== ";" && !isValidDnsHostnameTarget(value)) {
    return { ok: false, error: "CAA CA domain must be a valid hostname or ';'" };
  }
  if (tag === "iodef" && !/^(mailto:|https?:\/\/)/i.test(value)) {
    return { ok: false, error: "CAA iodef value must start with mailto:, http://, or https://" };
  }

  return {
    ok: true,
    flags,
    tag,
    value,
    formatted: `${flags} ${tag} "${value}"`,
  };
}

export const PHASE_1_RECORD_TYPES = [
  "A",
  "AAAA",
  "CNAME",
  "TXT",
  "MX",
  "NS",
  "SRV",
  "CAA",
] as const;

export const PROXIABLE_RECORD_TYPES = new Set(["A", "AAAA", "CNAME"]);

export function isProxiableRecordType(type: string): boolean {
  return PROXIABLE_RECORD_TYPES.has(String(type || "").trim().toUpperCase());
}

export function validateDnsComment(comment: unknown): {
  valid: boolean;
  error?: string;
  comment?: string | null;
} {
  if (comment === undefined) return { valid: true };
  if (comment === null) return { valid: true, comment: null };
  if (typeof comment !== "string") {
    return { valid: false, error: "Comment must be a string" };
  }
  const trimmed = comment.trim();
  if (trimmed.length > 100) {
    return { valid: false, error: "Comment must be 100 characters or fewer" };
  }
  return { valid: true, comment: trimmed || null };
}

export interface DnsValidationResult {
  valid: boolean;
  error?: string;
  normalizedContent?: string;
  cfContent?: string;
  cfData?: Record<string, unknown>;
  priority?: number;
}

export function isCloudflareRecordMissingError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err || "");
  return /record does not exist|could not find|not found|could not route to|81044|7003/i.test(
    msg,
  );
}

function parseIntInRange(
  val: unknown,
  label: string,
  min: number,
  max: number,
): { ok: true; value: number } | { ok: false; error: string } {
  const n =
    typeof val === "number"
      ? val
      : typeof val === "string" && /^\d+$/.test(val.trim())
        ? Number(val.trim())
        : NaN;
  if (!Number.isInteger(n) || n < min || n > max) {
    return { ok: false, error: `${label} must be an integer between ${min} and ${max}` };
  }
  return { ok: true, value: n };
}

export function validateDnsRecordInput(
  type: string,
  value: string,
  extra?: {
    priority?: number | null;
    data?: Record<string, unknown> | null;
    name?: string | null;
  },
): DnsValidationResult {
  const upperType = String(type || "").trim().toUpperCase();
  const raw = String(value ?? "");
  const trimmed = raw.trim();
  const data =
    extra?.data && typeof extra.data === "object" && !Array.isArray(extra.data)
      ? extra.data
      : null;

  if (!trimmed && !data) {
    return { valid: false, error: `${upperType || "DNS"} record value is required` };
  }

  switch (upperType) {
    case "A": {
      if (!isValidIpv4(trimmed)) {
        return { valid: false, error: "Invalid IPv4 address (expected 4 octets 0-255, e.g. 203.0.113.10)" };
      }
      return { valid: true, normalizedContent: trimmed, cfContent: trimmed };
    }
    case "AAAA": {
      if (!isValidIpv6(trimmed)) {
        return { valid: false, error: "Invalid IPv6 address (expected valid hex groups, e.g. 2001:db8::1)" };
      }
      const clean = trimmed.replace(/^\[|\]$/g, "");
      return { valid: true, normalizedContent: clean, cfContent: clean };
    }
    case "CNAME": {
      if (!isValidDnsHostnameTarget(trimmed)) {
        return { valid: false, error: "Invalid CNAME target: enter a valid hostname (underscores and trailing dots allowed; no IP addresses or URLs)" };
      }
      return { valid: true, normalizedContent: trimmed, cfContent: trimmed };
    }
    case "MX": {
      if (!isValidDnsHostnameTarget(trimmed)) {
        return { valid: false, error: "Invalid MX mail server: enter a valid hostname (underscores and trailing dots allowed)" };
      }
      if (extra?.priority !== undefined && extra.priority !== null) {
        if (!Number.isInteger(extra.priority) || extra.priority < 0 || extra.priority > 65535) {
          return { valid: false, error: "MX priority must be between 0 and 65535" };
        }
      }
      return {
        valid: true,
        normalizedContent: trimmed,
        cfContent: trimmed,
        ...(extra?.priority !== undefined && extra?.priority !== null ? { priority: extra.priority } : {}),
      };
    }
    case "NS": {
      if (!isValidDnsHostnameTarget(trimmed)) {
        return { valid: false, error: "Invalid NS nameserver: enter a valid hostname" };
      }
      return { valid: true, normalizedContent: trimmed, cfContent: trimmed };
    }
    case "TXT": {
      if (!trimmed) {
        return { valid: false, error: "TXT record content is required" };
      }
      if (trimmed.includes("\0")) {
        return { valid: false, error: "TXT record cannot contain null bytes" };
      }
      if (utf8ByteLength(trimmed) > 4096) {
        return { valid: false, error: "TXT record exceeds maximum 4096-byte length" };
      }
      const cfContent = formatTxtForCloudflare(trimmed);
      return { valid: true, normalizedContent: trimmed, cfContent };
    }
    case "SRV": {
      if (extra?.name && extra.name.trim()) {
        const cleanName = normalizeDnsName(extra.name);
        const labels = cleanName.split(".");
        if (labels.length < 3 || !labels[0].startsWith("_") || !labels[1].startsWith("_")) {
          return {
            valid: false,
            error: "SRV name must begin with _service._protocol (e.g. _sip._tcp)",
          };
        }
      }

      if (data) {
        const p = parseIntInRange(data.priority ?? extra?.priority ?? 0, "SRV priority", 0, 65535);
        if (!p.ok) return { valid: false, error: p.error };
        const w = parseIntInRange(data.weight ?? 0, "SRV weight", 0, 65535);
        if (!w.ok) return { valid: false, error: w.error };
        const port = parseIntInRange(data.port, "SRV port", 1, 65535);
        if (!port.ok) return { valid: false, error: port.error };
        const target = String(data.target ?? "").trim();
        if (target !== "." && !isValidDnsHostnameTarget(target)) {
          return { valid: false, error: "SRV target must be a valid hostname" };
        }
        return {
          valid: true,
          priority: p.value,
          normalizedContent: `${p.value} ${w.value} ${port.value} ${target}`,
          cfData: {
            priority: p.value,
            weight: w.value,
            port: port.value,
            target,
          },
        };
      }

      const parsed = parseSrvValue(trimmed, extra?.priority);
      if (!parsed.ok) {
        return { valid: false, error: parsed.error };
      }
      return {
        valid: true,
        priority: parsed.priority,
        normalizedContent: parsed.formatted,
        cfData: {
          priority: parsed.priority,
          weight: parsed.weight,
          port: parsed.port,
          target: parsed.target,
        },
      };
    }
    case "CAA": {
      if (data) {
        const flags = parseIntInRange(data.flags ?? 0, "CAA flags", 0, 255);
        if (!flags.ok) return { valid: false, error: flags.error };
        const tag = String(data.tag ?? "").trim().toLowerCase();
        if (tag !== "issue" && tag !== "issuewild" && tag !== "iodef") {
          return { valid: false, error: "CAA tag must be issue, issuewild, or iodef" };
        }
        const caaVal = String(data.value ?? "").trim();
        if (!caaVal) {
          return { valid: false, error: "CAA value cannot be empty" };
        }
        if ((tag === "issue" || tag === "issuewild") && caaVal !== ";" && !isValidDnsHostnameTarget(caaVal)) {
          return { valid: false, error: "CAA CA domain must be a valid hostname or ';'" };
        }
        if (tag === "iodef" && !/^(mailto:|https?:\/\/)/i.test(caaVal)) {
          return { valid: false, error: "CAA iodef value must start with mailto:, http://, or https://" };
        }
        return {
          valid: true,
          normalizedContent: `${flags.value} ${tag} "${caaVal}"`,
          cfData: {
            flags: flags.value,
            tag,
            value: caaVal,
          },
        };
      }

      const parsed = parseCaaValue(trimmed);
      if (!parsed.ok) {
        return { valid: false, error: parsed.error };
      }
      return {
        valid: true,
        normalizedContent: parsed.formatted,
        cfData: {
          flags: parsed.flags,
          tag: parsed.tag,
          value: parsed.value,
        },
      };
    }
    default:
      return { valid: false, error: `Unsupported record type: ${upperType}` };
  }
}
