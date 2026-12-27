import Redis from 'ioredis'
import { config } from './config.js'

let client: Redis | null = null
let lastErrorLogAt = 0

export function logRedisError(scope: string) {
  return (err: Error) => {
    const now = Date.now()
    if (now - lastErrorLogAt > 5000) {
      lastErrorLogAt = now
      console.error(`[redis:${scope}] ${err.message}`)
    }
  }
}

export function getRedis(): Redis | null {
  return client
}

export async function initRedis(): Promise<Redis | null> {
  if (!config.redisUrl) {
    console.warn('[redis] REDIS_URL is not set; using in-process events and memory rate limits')
    return null
  }
  const candidate = new Redis(config.redisUrl, {
    lazyConnect: true,
    maxRetriesPerRequest: 2,
    connectTimeout: 5000,
    retryStrategy: (times) => Math.min(2000, 250 * times),
  })
  candidate.on('error', logRedisError('main'))
  try {
    await candidate.connect()
    const pong = await candidate.ping()
    if (pong !== 'PONG') throw new Error(`unexpected PING reply: ${pong}`)
    client = candidate
    console.log('[redis] connected')
    return candidate
  } catch (err) {
    console.warn(`[redis] unavailable at startup, continuing without it: ${(err as Error).message}`)
    candidate.disconnect()
    return null
  }
}

export async function closeRedis(): Promise<void> {
  if (!client) return
  const current = client
  client = null
  try {
    await current.quit()
  } catch {
    current.disconnect()
  }
}
