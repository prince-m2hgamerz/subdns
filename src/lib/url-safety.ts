import "server-only";
import { lookup } from "dns/promises";
import { isIP } from "net";

function ipv4ToInt(ip: string): number | null {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  let num = 0;
  for (const part of parts) {
    if (!/^\d+$/.test(part)) return null;
    const octet = Number(part);
    if (octet < 0 || octet > 255) return null;
    num = (num << 8) | octet;
  }
  return num >>> 0;
}

function inCidr4(ipInt: number, base: string, prefixLen: number): boolean {
  const baseInt = ipv4ToInt(base);
  if (baseInt === null) return false;
  const mask = prefixLen === 0 ? 0 : (~0 << (32 - prefixLen)) >>> 0;
  return (ipInt & mask) === (baseInt & mask);
}

export function isPrivateIp(rawIp: string): boolean {
  const ip = rawIp.trim().replace(/^\[|\]$/g, "").split("%")[0].toLowerCase();
  const kind = isIP(ip);

  if (kind === 4) {
    const num = ipv4ToInt(ip);
    if (num === null) return true;
    return (
      inCidr4(num, "0.0.0.0", 8) ||
      inCidr4(num, "10.0.0.0", 8) ||
      inCidr4(num, "100.64.0.0", 10) ||
      inCidr4(num, "127.0.0.0", 8) ||
      inCidr4(num, "169.254.0.0", 16) ||
      inCidr4(num, "172.16.0.0", 12) ||
      inCidr4(num, "192.0.0.0", 24) ||
      inCidr4(num, "192.0.2.0", 24) ||
      inCidr4(num, "192.168.0.0", 16) ||
      inCidr4(num, "198.18.0.0", 15) ||
      inCidr4(num, "198.51.100.0", 24) ||
      inCidr4(num, "203.0.113.0", 24) ||
      inCidr4(num, "224.0.0.0", 4) ||
      inCidr4(num, "240.0.0.0", 4)
    );
  }

  if (kind === 6) {
    if (ip === "::" || ip === "::1") return true;
    if (ip.startsWith("::ffff:")) {
      const mapped = ip.slice("::ffff:".length);
      return isPrivateIp(mapped);
    }
    if (ip.startsWith("fc") || ip.startsWith("fd")) return true; // fc00::/7 ULA
    if (ip.startsWith("fe8") || ip.startsWith("fe9") || ip.startsWith("fea") || ip.startsWith("feb")) {
      return true; // fe80::/10 link-local
    }
    if (ip.startsWith("ff")) return true; // ff00::/8 multicast
    if (ip.startsWith("64:ff9b:")) return true; // NAT64
    return false;
  }

  return true;
}

const BLOCKED_HOSTNAMES = new Set([
  "localhost",
  "localhost.localdomain",
  "ip6-localhost",
  "ip6-loopback",
  "metadata.google.internal",
  "metadata",
]);

export function validateSafeExternalUrl(
  rawUrl: string,
  options: { requireHttps?: boolean } = {},
): { ok: true; url: URL } | { ok: false; error: string } {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { ok: false, error: "Invalid URL format" };
  }

  if (options.requireHttps) {
    if (parsed.protocol !== "https:") {
      return { ok: false, error: "URL must start with https://" };
    }
  } else if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return { ok: false, error: "URL must use http:// or https://" };
  }

  if (parsed.username || parsed.password) {
    return { ok: false, error: "URLs with embedded credentials are not allowed" };
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (
    !host ||
    BLOCKED_HOSTNAMES.has(host) ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.endsWith(".localhost") ||
    host.endsWith(".arpa")
  ) {
    return { ok: false, error: "Internal or reserved hostnames are not allowed" };
  }

  if (isIP(host) && isPrivateIp(host)) {
    return { ok: false, error: "Private, loopback, or link-local IP addresses are not allowed" };
  }

  return { ok: true, url: parsed };
}

export async function assertSafePublicTarget(
  rawUrl: string,
  options: { requireHttps?: boolean } = {},
): Promise<{ ok: true; url: URL } | { ok: false; error: string }> {
  const staticCheck = validateSafeExternalUrl(rawUrl, options);
  if (!staticCheck.ok) return staticCheck;

  const host = staticCheck.url.hostname.replace(/^\[|\]$/g, "");
  if (isIP(host)) {
    return staticCheck;
  }

  try {
    const records = await lookup(host, { all: true, verbatim: true });
    if (!records || records.length === 0) {
      return { ok: false, error: "Target hostname did not resolve" };
    }
    for (const rec of records) {
      if (isPrivateIp(rec.address)) {
        return { ok: false, error: "Target resolves to a non-public IP address" };
      }
    }
    return staticCheck;
  } catch {
    return { ok: false, error: "Unable to resolve target hostname" };
  }
}
