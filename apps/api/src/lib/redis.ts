import Redis from 'ioredis'

// Singleton Redis client — shared across the app.
// Defaults to localhost:6379 in dev; override via REDIS_URL in production.
let _client: Redis | null = null

export function getRedis(): Redis {
  if (!_client) {
    _client = new Redis(process.env.REDIS_URL ?? 'redis://localhost:6379', {
      maxRetriesPerRequest: 3,
      lazyConnect: true,
    })
    _client.on('error', (err) => {
      // Log but don't crash — rate-limiting degrades gracefully if Redis is down
      console.error('[redis] connection error:', err.message)
    })
  }
  return _client
}

/**
 * Sliding-window rate limiter using a Redis sorted set.
 *
 * @param key     Unique key for this limit bucket (e.g. `rate:public:leads:127.0.0.1`)
 * @param limit   Maximum allowed requests in the window
 * @param windowMs Window size in milliseconds
 * @returns `{ allowed: boolean; remaining: number; retryAfterMs: number }`
 */
export async function slidingWindowLimit(
  key: string,
  limit: number,
  windowMs: number,
): Promise<{ allowed: boolean; remaining: number; retryAfterMs: number }> {
  const redis = getRedis()
  const now = Date.now()
  const windowStart = now - windowMs

  // Unique member per request — include timestamp + random suffix to avoid collisions
  const member = `${now}-${Math.random().toString(36).slice(2)}`

  const pipeline = redis.pipeline()
  // Remove expired entries outside the current window
  pipeline.zremrangebyscore(key, '-inf', windowStart)
  // Add current request
  pipeline.zadd(key, now, member)
  // Count requests in current window
  pipeline.zcard(key)
  // Set TTL so the key auto-expires
  pipeline.pexpire(key, windowMs)

  const results = await pipeline.exec()
  // zcard result is at index 2 (0-indexed)
  const count = (results?.[2]?.[1] as number) ?? 0

  if (count > limit) {
    // Find the oldest entry to tell the client when they can retry
    const oldest = await redis.zrange(key, 0, 0, 'WITHSCORES')
    const oldestTs = oldest[1] ? Number(oldest[1]) : now
    const retryAfterMs = Math.max(0, oldestTs + windowMs - now)
    return { allowed: false, remaining: 0, retryAfterMs }
  }

  return { allowed: true, remaining: limit - count, retryAfterMs: 0 }
}
