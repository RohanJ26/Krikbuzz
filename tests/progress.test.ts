import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import WebSocket from 'ws'
import { adminLogin, api, getState, startTestApp, stepBall, type TestApp } from './helpers'

let t: TestApp
let adminToken: string

beforeAll(async () => {
  t = await startTestApp()
  adminToken = (await adminLogin(t.baseUrl)).token
}, 30_000)

afterAll(async () => {
  await t.bundle.close()
}, 30_000)

describe('live match progress (worm and run rates)', () => {
  it('returns per-ball cumulative points for both innings in the match state', async () => {
    const state = await getState(t.baseUrl)
    const progress = state.progress
    expect(progress).toBeTruthy()
    expect(progress.matchId).toBe('demo')
    expect(progress.cycle).toBe(state.match.cycle)
    expect(progress.oversPerInnings).toBe(state.match.oversPerInnings)
    expect(progress.totalBalls).toBe(state.match.oversPerInnings * 6)
    expect(Array.isArray(progress.innings)).toBe(true)

    const current = progress.innings.find((innings: any) => innings.innings === progress.currentInnings)
    expect(current).toBeTruthy()
    expect(current.points[0]).toEqual({ runs: 0, wickets: 0, legalBalls: 0 })
    const last = current.points[current.points.length - 1]
    expect(last.runs).toBe(current.runs)
    expect(last.wickets).toBe(current.wickets)
    expect(last.legalBalls).toBe(current.legalBalls)
    expect(typeof current.runRate).toBe('number')

    for (let index = 1; index < current.points.length; index += 1) {
      const previous = current.points[index - 1]
      const point = current.points[index]
      expect(point.legalBalls).toBeGreaterThanOrEqual(previous.legalBalls)
      expect(point.runs).toBeGreaterThanOrEqual(previous.runs)
    }

    if (progress.currentInnings === 2) {
      expect(progress.comparison).toBeTruthy()
      expect(progress.comparison.secondRuns).toBe(current.runs)
      expect(typeof progress.comparison.diff).toBe('number')
    } else {
      expect(progress.comparison).toBeNull()
    }
  })

  it('ships fresh progress with every ball event over the live socket', async () => {
    const state = await getState(t.baseUrl)
    const baseSeq = state.recentBalls.at(-1)?.seq ?? 0

    const ws = new WebSocket(`${t.wsUrl}?matchId=demo&since=${baseSeq}`)
    const messages: Array<Record<string, any>> = []
    ws.on('message', (raw) => {
      try {
        messages.push(JSON.parse(String(raw)) as Record<string, any>)
      } catch {
        // Ignore malformed frames in tests.
      }
    })

    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Socket never synced')), 8000)
      const check = setInterval(() => {
        if (messages.some((msg) => msg.type === 'synced')) {
          clearInterval(check)
          clearTimeout(timer)
          resolve()
        }
      }, 50)
    })

    await stepBall(t.baseUrl, adminToken)

    await new Promise<void>((resolve, reject) => {
      const startedAt = Date.now()
      const check = setInterval(() => {
        if (messages.some((msg) => msg.type === 'ball' && msg.seq > baseSeq && msg.progress)) {
          clearInterval(check)
          resolve()
        } else if (Date.now() - startedAt > 6000) {
          clearInterval(check)
          reject(new Error('No ball event with progress arrived'))
        }
      }, 50)
    })

    const ball = messages.find((msg) => msg.type === 'ball' && msg.seq > baseSeq && msg.progress)
    expect(ball).toBeTruthy()
    if (!ball) throw new Error('Missing ball event')
    expect(ball.progress.matchId).toBe('demo')
    const current = ball.progress.innings.find(
      (innings: any) => innings.innings === ball.progress.currentInnings,
    )
    expect(current).toBeTruthy()
    expect(current.runs).toBe(ball.score.runs)
    expect(current.legalBalls).toBe(ball.score.legalBalls)
    expect(current.points[current.points.length - 1].runs).toBe(ball.score.runs)

    await new Promise<void>((resolve) => {
      ws.once('close', () => resolve())
      ws.close()
    })
  }, 20_000)
})
