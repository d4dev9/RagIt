interface RateLimitBucket {
  count: number
  resetAt: number
}

export interface RateLimitResult {
  readonly allowed: boolean
  readonly retryAfterSeconds: number
}

const buckets = new Map<string, RateLimitBucket>()
const MAX_BUCKETS = 10_000

function pruneBuckets(now: number): void {
  if (buckets.size < MAX_BUCKETS) {
    return
  }

  for (const [key, bucket] of buckets) {
    if (bucket.resetAt <= now) {
      buckets.delete(key)
    }
  }

  // Enforce a hard memory cap for low-RAM free-tier containers.
  while (buckets.size >= MAX_BUCKETS) {
    const oldestKey = buckets.keys().next().value

    if (oldestKey === undefined) {
      break
    }

    buckets.delete(oldestKey)
  }
}

export function getClientIp(request: Request): string {
  if (process.env.TRUST_PROXY_HEADERS !== 'false') {
    const forwarded = request.headers.get('x-forwarded-for')

    if (forwarded) {
      const first = forwarded.split(',', 1)[0]?.trim()

      if (first) {
        return first
      }
    }

    const realIp = request.headers.get('x-real-ip')?.trim()

    if (realIp) {
      return realIp
    }
  }

  return 'local'
}

export function checkRateLimit(
  key: string,
  limit: number,
  windowMs: number,
  now: number = Date.now()
): RateLimitResult {
  pruneBuckets(now)
  const existing = buckets.get(key)

  if (!existing || existing.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs })

    return { allowed: true, retryAfterSeconds: 0 }
  }

  if (existing.count >= limit) {
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((existing.resetAt - now) / 1000)
    )

    return { allowed: false, retryAfterSeconds }
  }

  existing.count += 1

  return { allowed: true, retryAfterSeconds: 0 }
}
