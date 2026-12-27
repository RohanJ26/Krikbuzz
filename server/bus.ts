import type Redis from 'ioredis'
import { logRedisError } from './redis.js'

export type BusEvent = { type: string; matchId?: string; [key: string]: unknown }
export type BusHandler = (event: BusEvent) => void

export interface EventBus {
  readonly kind: 'redis' | 'memory'
  publish(event: BusEvent): Promise<void>
  subscribe(handler: BusHandler): () => void
  close(): Promise<void>
}

const EVENTS_CHANNEL = 'krikbuzz:events'

class MemoryBus implements EventBus {
  readonly kind = 'memory' as const
  private handlers = new Set<BusHandler>()

  async publish(event: BusEvent): Promise<void> {
    for (const handler of this.handlers) {
      try {
        handler(event)
      } catch (err) {
        console.error('[bus] handler failed:', (err as Error).message)
      }
    }
  }

  subscribe(handler: BusHandler): () => void {
    this.handlers.add(handler)
    return () => this.handlers.delete(handler)
  }

  async close(): Promise<void> {
    this.handlers.clear()
  }
}

class RedisBus implements EventBus {
  readonly kind = 'redis' as const
  private handlers = new Set<BusHandler>()
  private subscriber: Redis
  private ready: Promise<void>

  constructor(private publisher: Redis) {
    this.subscriber = publisher.duplicate({ lazyConnect: true, maxRetriesPerRequest: null })
    this.subscriber.on('error', logRedisError('subscriber'))
    this.subscriber.on('message', (channel, message) => {
      if (channel !== EVENTS_CHANNEL) return
      let event: BusEvent
      try {
        event = JSON.parse(message) as BusEvent
      } catch {
        return
      }
      for (const handler of this.handlers) {
        try {
          handler(event)
        } catch (err) {
          console.error('[bus] handler failed:', (err as Error).message)
        }
      }
    })
    this.ready = this.connect()
  }

  private async connect(): Promise<void> {
    try {
      await this.subscriber.connect()
      await this.subscriber.subscribe(EVENTS_CHANNEL)
    } catch (err) {
      console.error(`[bus] subscriber failed to connect: ${(err as Error).message}`)
    }
  }

  async publish(event: BusEvent): Promise<void> {
    await this.publisher.publish(EVENTS_CHANNEL, JSON.stringify(event))
  }

  subscribe(handler: BusHandler): () => void {
    this.handlers.add(handler)
    void this.ready
    return () => this.handlers.delete(handler)
  }

  async close(): Promise<void> {
    this.handlers.clear()
    try {
      await this.subscriber.unsubscribe(EVENTS_CHANNEL)
    } catch {
      // Ignore: the connection may already be gone.
    }
    this.subscriber.disconnect()
  }
}

export async function createBus(redis: Redis | null): Promise<EventBus> {
  if (!redis) return new MemoryBus()
  const bus = new RedisBus(redis)
  // Give the subscriber a brief moment so the first ball isn't published into the void.
  await new Promise((resolve) => setTimeout(resolve, 150))
  return bus
}
