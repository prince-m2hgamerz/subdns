import "server-only";
import { lookup } from "dns/promises";
import { isIP } from "net";
import http from "node:http";
import https from "node:https";

export interface PinnedAddress {
  address: string;
  family: 4 | 6;
}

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
    if (ip.startsWith("fec") || ip.startsWith("fed") || ip.startsWith("fee") || ip.startsWith("fef")) {
      return true; // fec0::/10 deprecated site-local
    }
    if (ip.startsWith("ff")) return true; // ff00::/8 multicast
    if (ip.startsWith("64:ff9b:") || ip.startsWith("100::")) return true; // NAT64 & discard-only
    if (ip.startsWith("2001:db8:") || ip.startsWith("2001:0:")) return true; // documentation & Teredo
    if (/^::[0-9a-f]{1,4}:[0-9a-f]{1,4}$/i.test(ip) || /^::(\d+\.){3}\d+$/.test(ip)) {
      return true; // IPv4-compatible IPv6
    }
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

  if (parsed.port) {
    const portNum = Number(parsed.port);
    if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) {
      return { ok: false, error: "Invalid URL port" };
    }
    if (portNum < 1024 && portNum !== 80 && portNum !== 443) {
      return { ok: false, error: "Privileged non-HTTP ports are not allowed" };
    }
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

  const ipKind = isIP(host);
  if (ipKind && isPrivateIp(host)) {
    return { ok: false, error: "Private, loopback, or link-local IP addresses are not allowed" };
  }

  return { ok: true, url: parsed };
}

export async function assertSafePublicTarget(
  rawUrl: string,
  options: { requireHttps?: boolean } = {},
): Promise<{ ok: true; url: URL; addresses: PinnedAddress[] } | { ok: false; error: string }> {
  const staticCheck = validateSafeExternalUrl(rawUrl, options);
  if (!staticCheck.ok) return staticCheck;

  const host = staticCheck.url.hostname.replace(/^\[|\]$/g, "");
  const ipKind = isIP(host);
  if (ipKind === 4 || ipKind === 6) {
    return {
      ok: true,
      url: staticCheck.url,
      addresses: [{ address: host, family: ipKind }],
    };
  }

  try {
    const records = await lookup(host, { all: true, verbatim: true });
    if (!records || records.length === 0) {
      return { ok: false, error: "Target hostname did not resolve" };
    }
    const pinned: PinnedAddress[] = [];
    for (const rec of records) {
      if (isPrivateIp(rec.address)) {
        return { ok: false, error: "Target resolves to a non-public IP address" };
      }
      if (rec.family === 4 || rec.family === 6) {
        pinned.push({ address: rec.address, family: rec.family });
      }
    }
    if (pinned.length === 0) {
      return { ok: false, error: "Target hostname yielded no valid addresses" };
    }
    return { ok: true, url: staticCheck.url, addresses: pinned };
  } catch {
    return { ok: false, error: "Unable to resolve target hostname" };
  }
}

/**
 * Performs an HTTP(S) request strictly pinned to pre-validated public IPs,
 * eliminating TOCTOU DNS rebinding windows and preventing redirect SSRF.
 */
export async function safePublicFetch(
  target: { url: URL; addresses: PinnedAddress[] },
  init: {
    method?: string;
    headers?: Record<string, string>;
    body?: string;
    redirect?: "error" | "manual";
    timeoutMs?: number;
    maxResponseBytes?: number;
  } = {},
): Promise<{ status: number; ok: boolean; body: string }> {
  const { url, addresses } = target;
  if (!addresses || addresses.length === 0) {
    throw new Error("No validated public IP addresses available");
  }

  const primary = addresses[0];
  const isHttps = url.protocol === "https:";
  const method = (init.method || "GET").toUpperCase();
  const redirectMode = init.redirect || "error";
  const timeoutMs = init.timeoutMs ?? 10_000;
  const maxBytes = init.maxResponseBytes ?? 512 * 1024;
  const requestPath = `${url.pathname || "/"}${url.search || ""}`;
  const cleanHostname = url.hostname.replace(/^\[|\]$/g, "");

  return new Promise((resolve, reject) => {
    const pinnedLookup = (
      _hostname: string,
      opts: unknown,
      cb: (err: NodeJS.ErrnoException | null, address: string | Array<{ address: string; family: number }>, family?: number) => void,
    ) => {
      if (typeof opts === "object" && opts !== null && (opts as { all?: boolean }).all) {
        cb(null, addresses.map((a) => ({ address: a.address, family: a.family })));
      } else {
        cb(null, primary.address, primary.family);
      }
    };

    const transport = isHttps ? https : http;
    const reqOptions: https.RequestOptions = {
      protocol: url.protocol,
      hostname: cleanHostname,
      port: url.port ? Number(url.port) : isHttps ? 443 : 80,
      path: requestPath,
      method,
      headers: {
        Host: url.host,
        ...(init.body ? { "Content-Length": String(Buffer.byteLength(init.body)) } : {}),
        ...(init.headers || {}),
      },
      lookup: pinnedLookup as never,
      ...(isHttps && !isIP(cleanHostname) ? { servername: cleanHostname } : {}),
    };

    const req = transport.request(reqOptions, (res) => {
      const status = res.statusCode ?? 0;

      if (redirectMode === "error" && status >= 300 && status < 400) {
        req.destroy();
        reject(new Error(`Redirect blocked (${status})`));
        return;
      }

      const chunks: Buffer[] = [];
      let totalBytes = 0;

      res.on("data", (chunk: Buffer) => {
        if (totalBytes < maxBytes) {
          const remaining = maxBytes - totalBytes;
          chunks.push(chunk.length > remaining ? chunk.subarray(0, remaining) : chunk);
        }
        totalBytes += chunk.length;
        if (totalBytes >= maxBytes) {
          res.destroy();
        }
      });

      res.on("end", () => {
        resolve({
          status,
          ok: status >= 200 && status < 300,
          body: Buffer.concat(chunks).toString("utf8"),
        });
      });

      res.on("close", () => {
        resolve({
          status,
          ok: status >= 200 && status < 300,
          body: Buffer.concat(chunks).toString("utf8"),
        });
      });
    });

    req.setTimeout(timeoutMs, () => {
      req.destroy(new Error("Request timed out"));
    });

    req.on("error", (err) => {
      reject(err);
    });

    if (init.body) {
      req.write(init.body);
    }
    req.end();
  });
}
