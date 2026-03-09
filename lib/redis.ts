import Redis from "ioredis";

const globalForRedis = globalThis as unknown as { redis?: Redis };

export const redis =
  globalForRedis.redis ??
  new Redis(process.env.REDIS_URL || "redis://localhost:6379/0", {
    lazyConnect: true,
    maxRetriesPerRequest: 2
  });

redis.on("error", () => {
  // swallow connection errors and keep app available when Redis is down
});

if (process.env.NODE_ENV !== "production") {
  globalForRedis.redis = redis;
}

export async function safeRedisGet(key: string): Promise<string | null> {
  try {
    if (redis.status !== "ready") await redis.connect();
    return await redis.get(key);
  } catch {
    return null;
  }
}

export async function safeRedisSet(key: string, value: string, ttlSeconds: number): Promise<void> {
  try {
    if (redis.status !== "ready") await redis.connect();
    await redis.set(key, value, "EX", ttlSeconds);
  } catch {
    // ignore redis failures to keep api available
  }
}
