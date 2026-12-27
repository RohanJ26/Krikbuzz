import crypto from 'node:crypto'
import { getRedis } from './redis.js'

export type RateLimitResult = { allowed: boolean; retryAfterSeconds: number; remaining: number }

const SLIDING_WINDOW_LUA = `
local key = KEYS[1]
local now = tonumber(ARGV[1])
local window = tonumber(ARGV[2])
local limit = tonumber(ARGV[3])
local member = ARGV[4]
redis.call('ZREMRANGEBYSCORE', key, 0, now - window)
local count = redis.call('ZCARD', key)
if count >= limit then
  local oldest = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
  local retry = window
  if oldest[2] then
    retry = window - (now - tonumber(oldest[2]))
  end
  return {0, retry, 0}
end
redis.call('ZADD', key, now, member)
redis.call('PEXPIRE', key, window)
return {1, 0, limit - count - 1}
`

const memoryWindows = new Map<string, number[]>()

function memoryLimit(key: string, limit: number, windowMs: number): RateLimitResult {
  const now = Date.now()
  const cutoff = now - windowMs
  const existing = (memoryWindows.get(key) ?? []).filter((stamp) => stamp > cutoff)
  if (existing.length >= limit) {
    const retryMs = Math.max(1, existing[0] + windowMs - now)
    memoryWindows.set(key, existing)
    return { allowed: false, retryAfterSeconds: Math.ceil(retryMs / 1000), remaining: 0 }
  }
  existing.push(now)
  memoryWindows.set(key, existing)
  if (memoryWindows.size > 5000) {
    for (const [storedKey, stamps] of memoryWindows) {
      if (!stamps.some((stamp) => stamp > cutoff)) memoryWindows.delete(storedKey)
    }
  }
  return { allowed: true, retryAfterSeconds: 0, remaining: Math.max(0, limit - existing.length) }
}

export async function checkRateLimit(key: string, limit: number, windowMs: number): Promise<RateLimitResult> {
  const redis = getRedis()
  if (!redis || redis.status !== 'ready') return memoryLimit(key, limit, windowMs)
  try {
    const now = Date.now()
    const member = `${now}-${crypto.randomUUID()}`
    const raw = (await redis.eval(SLIDING_WINDOW_LUA, 1, key, now, windowMs, limit, member)) as
      | [number, number, number]
      | null
    if (!Array.isArray(raw)) throw new Error('unexpected rate limit reply')
    const allowed = Number(raw[0]) === 1
    const retryMs = Number(raw[1])
    return {
      allowed,
      retryAfterSeconds: allowed ? 0 : Math.max(1, Math.ceil(retryMs / 1000)),
      remaining: Number(raw[2]),
    }
  } catch (err) {
    console.error(`[ratelimit] redis failed, using memory: ${(err as Error).message}`)
    return memoryLimit(key, limit, windowMs)
  }
}

export async function checkChatRateLimit(userId: string, matchId: string, limit: number, windowMs: number) {
  return checkRateLimit(`krik:rl:chat:${matchId}:${userId}`, limit, windowMs)
}

export async function checkAskRateLimit(identity: string, limit: number): Promise<RateLimitResult> {
  return checkRateLimit(`krik:rl:ask:${identity}`, limit, 60_000)
}
