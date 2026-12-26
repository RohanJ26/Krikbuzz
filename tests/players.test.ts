import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { api, startTestApp, type TestApp } from './helpers'

let t: TestApp

beforeAll(async () => {
  t = await startTestApp()
}, 30_000)

afterAll(async () => {
  await t.bundle.close()
}, 30_000)

describe('match centre extras: squads, player stats and live scorecard', () => {
  it('serves both squads with tournament summaries', async () => {
    const res = await api(t.baseUrl, '/api/matches/demo/squads')
    expect(res.status).toBe(200)
    expect(res.data.teams).toHaveLength(2)
    expect(res.data.teams[0].players).toHaveLength(12)
    const player = res.data.teams[0].players[0]
    expect(['Batter', 'Bowler']).toContain(player.role)
    expect(typeof player.runs).toBe('number')
    expect(typeof player.wickets).toBe('number')
    expect(res.data.gamesCovered).toBeGreaterThan(0)
  })

  it('serves a player tournament profile and 404s for an unknown name', async () => {
    const squads = await api(t.baseUrl, '/api/matches/demo/squads')
    const name: string = squads.data.teams[0].players[0].name
    const res = await api(t.baseUrl, `/api/matches/demo/players/${encodeURIComponent(name)}`)
    expect(res.status).toBe(200)
    expect(res.data.name).toBe(name)
    expect(res.data.batting).not.toBeNull()
    expect(res.data.gamesCovered).toBeGreaterThan(0)
    expect(Array.isArray(res.data.recentBatting)).toBe(true)

    const missing = await api(t.baseUrl, '/api/matches/demo/players/No%20Such%20Player')
    expect(missing.status).toBe(404)
  })

  it('serves the live game scorecard and every ball of the current game', async () => {
    const card = await api(t.baseUrl, '/api/matches/demo/scorecard')
    expect(card.status).toBe(200)
    expect(card.data.innings.length).toBeGreaterThanOrEqual(1)
    expect(Array.isArray(card.data.innings[0].scorecard.batting)).toBe(true)
    expect(typeof card.data.innings[0].scorecard.bowling).toBe('object')

    const balls = await api(t.baseUrl, '/api/matches/demo/game/balls')
    expect(balls.status).toBe(200)
    expect(typeof balls.data.cycle).toBe('number')
    for (const ball of balls.data.balls) expect(ball.cycle).toBe(balls.data.cycle)
    for (let i = 1; i < balls.data.balls.length; i += 1) {
      expect(balls.data.balls[i].seq).toBeGreaterThan(balls.data.balls[i - 1].seq)
    }
  })
})
