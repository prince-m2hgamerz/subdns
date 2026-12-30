import { Redis } from "@upstash/redis";

const redis = process.env.REDIS_URL
  ? new Redis({
      url: process.env.REDIS_URL,
      token: process.env.REDIS_TOKEN || "",
    })
  : null;

const globalForCache = globalThis as unknown as {
  __inMemoryCache?: Map<string, { data: string; expiry: number }>;
};
if (!globalForCache.__inMemoryCache) {
  globalForCache.__inMemoryCache = new Map();
}
const cache = globalForCache.__inMemoryCache;

export async function getCached<T>(key: string): Promise<T | null> {
  if (redis) {
    try {
      return await redis.get<T>(key);
    } catch {
      return null;
    }
  }
  const item = cache.get(key);
  if (item && Date.now() < item.expiry) {
    return JSON.parse(item.data) as T;
  }
  cache.delete(key);
  return null;
}

export async function setCache<T>(
  key: string,
  data: T,
  ttlSeconds = 300,
): Promise<void> {
  if (redis) {
    try {
      await redis.setex(key, ttlSeconds, JSON.stringify(data));
      return;
    } catch {
      // Fallback cleanly to in-memory cache below
    }
  }
  cache.set(key, {
    data: JSON.stringify(data),
    expiry: Date.now() + ttlSeconds * 1000,
  });
}

export async function invalidateCache(key: string): Promise<void> {
  if (redis) {
    try {
      await redis.del(key);
      return;
    } catch {
      // Fallback cleanly to in-memory cache below
    }
  }
  cache.delete(key);
}

export async function invalidateCachePattern(pattern: string): Promise<void> {
  if (redis) {
    try {
      const keys = await redis.keys(pattern);
      if (keys.length > 0) {
        await redis.del(...keys);
      }
      return;
    } catch {
      // Fallback cleanly to in-memory cache below
    }
  }
  for (const key of cache.keys()) {
    if (key.startsWith(pattern)) cache.delete(key);
  }
}
