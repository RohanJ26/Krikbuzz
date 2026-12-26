import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import WebSocket from 'ws'
import { adminLogin, api, getState, startTestApp, stepBall, type TestApp } from './helpers'

let t: TestApp
let adminToken: string

type SocketMessage = { msg: Record<string, any>; at: number }

type TestSocket = {
  ws: WebSocket
  messages: SocketMessage[]
  waitFor: (predicate: (msg: Record<string, any>, at: number) => boolean, timeoutMs?: number) => Promise<SocketMessage>
  close: () => Promise<void>
}

function openSocket(since?: number): Promise<TestSocket> {
  const url = new URL(t.wsUrl)
  url.searchParams.set('matchId', 'demo')
  if (since != null) url.searchParams.set('since', String(since))
  const ws = new WebSocket(url)
  const messages: SocketMessage[] = []
  const waiters = new Set<{
    predicate: (msg: Record<string, any>, at: number) => boolean
    resolve: (entry: SocketMessage) => void
    reject: (err: Error) => void
    timer: NodeJS.Timeout
  }>()

  const socket: TestSocket = {
    ws,
    messages,
    waitFor(predicate, timeoutMs = 6000) {
      const existing = messages.find((entry) => predicate(entry.msg, entry.at))
      if (existing) return Promise.resolve(existing)
      return new Promise<SocketMessage>((resolve, reject) => {
        const waiter = {
          predicate,
          resolve,
          reject,
          timer: setTimeout(() => {
            waiters.delete(waiter)
            reject(new Error('Timed out waiting for WebSocket message'))
          }, timeoutMs),
        }
        waiters.add(waiter)
      })
    },
    close() {
      for (const waiter of waiters) clearTimeout(waiter.timer)
      waiters.clear()
      return new Promise<void>((resolve) => {
        if (ws.readyState === WebSocket.CLOSED) return resolve()
        ws.once('close', () => resolve())
        ws.close()
      })
    },
  }

  ws.on('message', (raw) => {
    let msg: Record<string, any>
    try {
      msg = JSON.parse(String(raw)) as Record<string, any>
    } catch {
      return
    }
    const entry = { msg, at: Date.now() }
    messages.push(entry)
    for (const waiter of Array.from(waiters)) {
      if (waiter.predicate(entry.msg, entry.at)) {
        clearTimeout(waiter.timer)
        waiters.delete(waiter)
        waiter.resolve(entry)
      }
    }
  })

  return new Promise<TestSocket>((resolve, reject) => {
    ws.once('open', () => resolve(socket))
    ws.once('error', (err) => reject(err as Error))
  })
}

beforeAll(async () => {
  t = await startTestApp()
  const admin = await adminLogin(t.baseUrl)
  adminToken = admin.token
  // Make sure at least a couple of balls exist for replay assertions.
  await stepBall(t.baseUrl, adminToken)
  await stepBall(t.baseUrl, adminToken)
}, 30_000)

afterAll(async () => {
  await t.bundle.close()
}, 30_000)

describe('M3 realtime WebSocket hub', () => {
  it('replays every missed ball in order before syncing a reconnecting fan', async () => {
    const all = await api(t.baseUrl, '/api/matches/demo/balls?since=0')
    const maxSeq: number = all.data.balls.at(-1).seq
    const since = Math.max(0, maxSeq - 3)

    const socket = await openSocket(since)
    const synced = await socket.waitFor((msg) => msg.type === 'synced', 8000)
    expect(synced.msg.matchId).toBe('demo')
    expect(synced.msg.lastSeq).toBeGreaterThanOrEqual(maxSeq)

    const stateIndex = socket.messages.findIndex((entry) => entry.msg.type === 'state')
    const syncedIndex = socket.messages.findIndex((entry) => entry.msg.type === 'synced')
    expect(stateIndex).toBeGreaterThanOrEqual(0)
    expect(stateIndex).toBeLessThan(syncedIndex)

    const replayed = socket.messages
      .slice(stateIndex + 1, syncedIndex)
      .filter((entry) => entry.msg.type === 'ball')

    let previous = since
    for (const entry of replayed) {
      expect(entry.msg.seq).toBeGreaterThan(previous)
      previous = entry.msg.seq
    }

    for (let seq = since + 1; seq <= maxSeq; seq += 1) {
      expect(replayed.some((entry) => entry.msg.seq === seq)).toBe(true)
    }
    await socket.close()
  }, 20_000)

  it('fans out a new ball to one connected fan within a second', async () => {
    const state = await getState(t.baseUrl)
    const before = await api(t.baseUrl, '/api/matches/demo/balls?since=0')
    const maxSeq: number = before.data.balls.at(-1).seq
    expect(state.match.id).toBe('demo')

    const socket = await openSocket(maxSeq)
    await socket.waitFor((msg) => msg.type === 'synced', 8000)

    const startedAt = Date.now()
    await stepBall(t.baseUrl, adminToken)
    const arrival = await socket.waitFor(
      (msg) => msg.type === 'ball' && typeof msg.seq === 'number' && msg.seq > maxSeq,
      3000,
    )
    const latency = arrival.at - startedAt
    expect(latency).toBeLessThan(1000)
    expect(arrival.msg.seq).toBeGreaterThan(maxSeq)
    await socket.close()
  }, 20_000)

  it('fans out every ball to 50 connected clients inside one second', async () => {
    const before = await api(t.baseUrl, '/api/matches/demo/balls?since=0')
    const baseSeq: number = before.data.balls.at(-1).seq

    const sockets = await Promise.all(Array.from({ length: 50 }, () => openSocket(baseSeq)))
    expect(sockets).toHaveLength(50)

    try {
      await Promise.all(sockets.map((socket) => socket.waitFor((msg) => msg.type === 'synced', 15_000)))

      const startedAt = Date.now()
      await stepBall(t.baseUrl, adminToken)

      const arrivals = await Promise.all(
        sockets.map((socket) =>
          socket.waitFor(
            (msg, at) => msg.type === 'ball' && typeof msg.seq === 'number' && msg.seq > baseSeq && at >= startedAt,
            3000,
          ),
        ),
      )

      const latencies = arrivals.map((entry) => entry.at - startedAt)
      const worst = Math.max(...latencies)
      expect(worst).toBeLessThan(1000)
      const seqs = new Set(arrivals.map((entry) => entry.msg.seq))
      expect(seqs.size).toBeGreaterThanOrEqual(1)
    } finally {
      await Promise.all(sockets.map((socket) => socket.close()))
    }
  }, 45_000)
})
