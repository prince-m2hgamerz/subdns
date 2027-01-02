import {
  STRUCTURED_DATA_RECORD_TYPES,
  formatTxtForCloudflare,
  validateDnsRecordInput,
  type DnsValidationResult,
} from "./dns-validation";

const CF_API = "https://api.cloudflare.com/client/v4";

interface CfResponse<T> {
  success: boolean;
  errors: { code: number; message: string }[];
  messages: string[];
  result: T;
}

async function cfFetch<T>(
  path: string,
  options: RequestInit = {},
  zoneId?: string
): Promise<CfResponse<T>> {
  const zone = typeof zoneId === "string" ? zoneId.trim() : "";
  const token = (process.env.CLOUDFLARE_API_TOKEN || "").trim();
  const email = (process.env.CLOUDFLARE_API_EMAIL || "").trim();
  const key = (process.env.CLOUDFLARE_API_KEY || "").trim();

  const useBearer = Boolean(token);
  const useGlobalKey = Boolean(email && key);

  if (!useBearer && !useGlobalKey) {
    throw new Error("Cloudflare credentials not configured");
  }
  if (!path.startsWith("/") && !zone) {
    throw new Error(
      "Cloudflare zone ID is required for DNS operations (root domain has no zone_id)"
    );
  }

  const url = `${CF_API}${path.startsWith("/") ? "" : `/zones/${zone}/`}${path.startsWith("/") ? path.slice(0) : path}`;

  const authHeaders: Record<string, string> = useBearer
    ? { Authorization: `Bearer ${token}` }
    : { "X-Auth-Email": email, "X-Auth-Key": key };

  const res = await fetch(url, {
    ...options,
    headers: {
      ...authHeaders,
      "Content-Type": "application/json",
      ...options.headers,
    },
  });

  let data: CfResponse<T>;
  try {
    data = await res.json();
  } catch {
    throw new Error(
      `Cloudflare API error (${res.status} ${res.statusText}): Non-JSON response`
    );
  }

  if (!data.success) {
    throw new Error(
      `Cloudflare API error: ${data.errors?.[0]?.message || "Unknown error"}`
    );
  }

  return data;
}

export async function findZoneIdByDomain(domain: string): Promise<string | null> {
  const clean = domain.trim().toLowerCase();
  if (!clean) return null;
  try {
    const res = await cfFetch<Array<{ id: string; name: string; status: string }>>(
      `/zones?name=${encodeURIComponent(clean)}`
    );
    const active = res.result?.find((z) => z.name.toLowerCase() === clean);
    return active?.id ?? null;
  } catch {
    return null;
  }
}

export function isCloudflareRecordMissingError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err || "");
  return /record does not exist|could not find|not found|could not route to|81044|7003/i.test(
    msg,
  );
}

export interface DnsRecord {
  id: string;
  type: string;
  name: string;
  content: string;
  proxied: boolean;
  ttl: number;
  priority?: number;
  data?: Record<string, unknown>;
  comment?: string;
  created_on: string;
  modified_on: string;
}

const CF_PROXIABLE_TYPES = new Set(["A", "AAAA", "CNAME"]);

function prepareCloudflareDnsPayload(params: {
  type?: string;
  name?: string;
  content?: string;
  ttl?: number;
  proxied?: boolean;
  priority?: number;
  data?: Record<string, unknown>;
  comment?: string;
}): Record<string, unknown> {
  const upperType = params.type ? String(params.type).trim().toUpperCase() : undefined;
  const payload: Record<string, unknown> = {};

  if (upperType) payload.type = upperType;
  if (params.name !== undefined) payload.name = params.name;

  const allowProxy = upperType ? CF_PROXIABLE_TYPES.has(upperType) : true;
  if (params.proxied !== undefined) {
    payload.proxied = allowProxy ? Boolean(params.proxied) : false;
  }

  if (payload.proxied === true) {
    payload.ttl = 1;
  } else if (params.ttl !== undefined) {
    payload.ttl = params.ttl;
  }

  if (params.comment !== undefined) {
    payload.comment = params.comment;
  }

  if (params.data !== undefined) {
    payload.data = params.data;
    return payload;
  }

  if (params.content !== undefined) {
    if (upperType === "TXT") {
      payload.content = formatTxtForCloudflare(params.content);
    } else if (upperType && STRUCTURED_DATA_RECORD_TYPES.has(upperType)) {
      const checked = validateDnsRecordInput(upperType, params.content, {
        priority: params.priority ?? null,
      });
      if (checked.valid && checked.cfData) {
        payload.data = checked.cfData;
      } else {
        payload.content = params.content;
      }
    } else {
      payload.content = params.content;
    }
  }

  if (params.priority !== undefined && payload.data === undefined) {
    payload.priority = params.priority;
  }

  return payload;
}

export async function createDnsRecord(params: {
  type: string;
  name: string;
  content?: string;
  ttl?: number;
  proxied?: boolean;
  priority?: number;
  data?: Record<string, unknown>;
  comment?: string;
}, zoneId?: string) {
  const body = prepareCloudflareDnsPayload(params);
  return cfFetch<DnsRecord>("dns_records", {
    method: "POST",
    body: JSON.stringify(body),
  }, zoneId);
}

export async function updateDnsRecord(
  recordId: string,
  params: {
    type?: string;
    name?: string;
    content?: string;
    ttl?: number;
    proxied?: boolean;
    priority?: number;
    data?: Record<string, unknown>;
    comment?: string;
  },
  zoneId?: string
) {
  const body = prepareCloudflareDnsPayload(params);
  return cfFetch<DnsRecord>(`dns_records/${recordId}`, {
    method: "PATCH",
    body: JSON.stringify(body),
  }, zoneId);
}

export async function deleteDnsRecord(recordId: string, zoneId?: string) {
  return cfFetch<{ id: string }>(`dns_records/${recordId}`, {
    method: "DELETE",
  }, zoneId);
}

export async function listDnsRecords(params?: {
  type?: string;
  name?: string;
  page?: number;
  per_page?: number;
}, zoneId?: string) {
  const query = new URLSearchParams();
  if (params?.type) query.set("type", params.type);
  if (params?.name) query.set("name", params.name);
  if (params?.page) query.set("page", params.page.toString());
  if (params?.per_page) query.set("per_page", params.per_page.toString());

  const qs = query.toString();
  return cfFetch<DnsRecord[]>(`dns_records${qs ? `?${qs}` : ""}`, {}, zoneId);
}

export async function getDnsRecord(recordId: string, zoneId?: string) {
  return cfFetch<DnsRecord>(`dns_records/${recordId}`, {}, zoneId);
}

export async function detectDuplicateRecords(
  type: string,
  name: string,
  content: string,
  zoneId?: string
): Promise<boolean> {
  if (typeof zoneId !== "string" || !zoneId.trim()) {
    throw new Error(
      "Cloudflare zone ID is required for DNS operations (root domain has no zone_id)"
    );
  }
  try {
    const records = await listDnsRecords({ type, name }, zoneId);
    return records.result.some(
      (r) => r.type === type && r.name === name && r.content === content
    );
  } catch {
    return false;
  }
}

export async function checkDnsPropagation(domain: string): Promise<{
  resolved: boolean;
  ips: string[];
  cloudflare: boolean;
}> {
  try {
    const dnsServers = [
      "https://cloudflare-dns.com/dns-query",
      "https://dns.google/resolve",
    ];
    const results: string[] = [];

    for (const server of dnsServers) {
      const url = `${server}?name=${encodeURIComponent(domain)}&type=A`;
      const res = await fetch(url, {
        headers: { Accept: "application/dns-json" },
        signal: AbortSignal.timeout(5000),
      });
      const data = (await res.json()) as { Answer?: Array<{ data: string }> };
      if (data.Answer) {
        data.Answer.forEach((a) => results.push(a.data));
      }
    }

    const uniqueIps = [...new Set(results)];
    const isCloudflare = uniqueIps.some(
      (ip) =>
        ip.startsWith("104.") ||
        ip.startsWith("172.") ||
        ip.startsWith("173.")
    );

    return {
      resolved: uniqueIps.length > 0,
      ips: uniqueIps,
      cloudflare: isCloudflare,
    };
  } catch {
    return { resolved: false, ips: [], cloudflare: false };
  }
}

export async function validateDnsRecord(
  type: string,
  value: string,
  extra?: {
    priority?: number | null;
    data?: Record<string, unknown> | null;
    name?: string | null;
  },
): Promise<DnsValidationResult> {
  return validateDnsRecordInput(type, value, extra);
}


