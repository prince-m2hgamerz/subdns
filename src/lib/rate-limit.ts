import "server-only";
import { Redis } from "@upstash/redis";

interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetSeconds: number;
  headers: Record<string, string>;
}

const redisUrl = process.env.REDIS_URL || process.env.UPSTASH_REDIS_REST_URL || "";
const redisToken = process.env.REDIS_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || "";

let cachedRedis: Redis | null | undefined;
function getRedisClient(): Redis | null {
  if (cachedRedis !== undefined) return cachedRedis;
  if (redisUrl && redisToken) {
    cachedRedis = new Redis({ url: redisUrl, token: redisToken });
  } else {
    cachedRedis = null;
  }
  return cachedRedis;
}

const globalForRateLimit = globalThis as unknown as {
  __subdnsRateLimitStore?: Map<string, { count: number; expiresAt: number }>;
};
if (!globalForRateLimit.__subdnsRateLimitStore) {
  globalForRateLimit.__subdnsRateLimitStore = new Map();
}
const memStore = globalForRateLimit.__subdnsRateLimitStore;
const MAX_MEM_ENTRIES = 10_000;

function incrementMemoryBucket(
  key: string,
  windowSeconds: number,
): { count: number; resetSeconds: number } {
  const now = Date.now();
  const existing = memStore.get(key);
  if (!existing || now >= existing.expiresAt) {
    if (memStore.size >= MAX_MEM_ENTRIES) {
      // Evict expired entries first, then clear oldest bucket if still full
      for (const [k, v] of memStore) {
        if (now >= v.expiresAt) memStore.delete(k);
      }
      if (memStore.size >= MAX_MEM_ENTRIES) {
        const firstKey = memStore.keys().next().value;
        if (firstKey) memStore.delete(firstKey);
      }
    }
    const expiresAt = now + windowSeconds * 1000;
    memStore.set(key, { count: 1, expiresAt });
    return { count: 1, resetSeconds: windowSeconds };
  }

  existing.count += 1;
  return {
    count: existing.count,
    resetSeconds: Math.max(1, Math.ceil((existing.expiresAt - now) / 1000)),
  };
}

export function getTrustedClientIp(headers: Headers): string {
  const vercelFwd = headers.get("x-vercel-forwarded-for");
  if (vercelFwd) {
    const parts = vercelFwd.split(",").map((s) => s.trim()).filter(Boolean);
    if (parts.length > 0) return parts[parts.length - 1];
  }

  const cfIp = headers.get("cf-connecting-ip")?.trim();
  if (cfIp) return cfIp;

  const realIp = headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;

  const xff = headers.get("x-forwarded-for");
  if (xff) {
    const parts = xff.split(",").map((s) => s.trim()).filter(Boolean);
    // Prefer the rightmost proxy-appended hop to resist client-prepended XFF spoofing
    if (parts.length > 0) return parts[parts.length - 1];
  }

  return "127.0.0.1";
}

export async function applyRateLimit(
  req: { headers: Headers },
  scope: string,
  maxRequests: number,
  windowSeconds: number,
  identifier?: string,
): Promise<RateLimitResult> {
  const keySubject = identifier?.trim() || getTrustedClientIp(req.headers);
  const bucketKey = `rl:${scope}:${keySubject}`;

  let count = 0;
  let resetSeconds = windowSeconds;
  const client = getRedisClient();

  if (client) {
    try {
      count = await client.incr(bucketKey);
      if (count === 1) {
        await client.expire(bucketKey, windowSeconds);
      }
      const ttl = await client.ttl(bucketKey).catch(() => windowSeconds);
      resetSeconds = ttl > 0 ? ttl : windowSeconds;
    } catch {
      const fallback = incrementMemoryBucket(bucketKey, windowSeconds);
      count = fallback.count;
      resetSeconds = fallback.resetSeconds;
    }
  } else {
    const mem = incrementMemoryBucket(bucketKey, windowSeconds);
    count = mem.count;
    resetSeconds = mem.resetSeconds;
  }

  const remaining = Math.max(0, maxRequests - count);
  const allowed = count <= maxRequests;
  const headers: Record<string, string> = {
    "X-RateLimit-Limit": String(maxRequests),
    "X-RateLimit-Remaining": String(remaining),
    ...(allowed ? {} : { "Retry-After": String(resetSeconds) }),
  };

  return { allowed, limit: maxRequests, remaining, resetSeconds, headers };
}
