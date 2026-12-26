import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { adminLogin, api, startTestApp, type TestApp } from './helpers'

let t: TestApp
let adminToken = ''

async function setSimulation(action: 'start' | 'stop'): Promise<void> {
  const res = await api(t.baseUrl, '/api/matches/demo/simulate', {
    method: 'POST',
    token: adminToken,
    body: { action },
  })
  expect(res.status).toBe(200)
}

beforeAll(async () => {
  t = await startTestApp()
  const admin = await adminLogin(t.baseUrl)
  adminToken = admin.token
  // Pause the shared simulator so the live game cannot roll over mid-test.
  await setSimulation('stop')
}, 45_000)

afterAll(async () => {
  if (adminToken) {
    await api(t.baseUrl, '/api/matches/demo/simulate', {
      method: 'POST',
      token: adminToken,
      body: { action: 'start' },
    }).catch(() => undefined)
  }
  await t.bundle.close()
}, 30_000)

describe('match archive', () => {
  it('lists finished games newest first with series ledger and no live game mixed in', async () => {
    const res = await api(t.baseUrl, '/api/matches/demo/archive?limit=200')
    expect(res.status).toBe(200)
    const { match, series, games } = res.data
    expect(match.id).toBe('demo')
    expect(Array.isArray(games)).toBe(true)

    for (let i = 1; i < games.length; i += 1) {
      const newer = Date.parse(games[i - 1].completedAt ?? games[i - 1].startedAt)
      const older = Date.parse(games[i].completedAt ?? games[i].startedAt)
      expect(newer).toBeGreaterThanOrEqual(older)
    }

    for (const game of games) {
      expect(game.gameNumber).toBeLessThan(match.cycle)
      expect(game.innings).toHaveLength(2)
      expect(game.innings[0].innings).toBe(1)
      expect(game.innings[1].innings).toBe(2)
      expect(typeof game.result).toBe('string')
      expect(game.result.length).toBeGreaterThan(0)
      expect(typeof game.hasScorecard).toBe('boolean')
    }

    expect(series.gamesPlayed).toBe(games.length)
    expect(series.teamAWins + series.teamBWins + series.ties).toBe(games.length)
    if (games.length > 0) {
      expect(series.highestTotal).toBeTruthy()
      expect(series.highestTotal.runs).toBe(
        Math.max(...games.flatMap((game: any) => game.innings.map((innings: any) => innings.runs))),
      )
    }
  })

  it('returns a detailed scorecard, replay balls and honours for a game with ball data', async () => {
    const archive = await api(t.baseUrl, '/api/matches/demo/archive?limit=200')
    const detailed = archive.data.games.find((game: any) => game.hasScorecard)
    if (!detailed) {
      // A brand-new database has no finished games yet; nothing to inspect.
      expect(archive.data.games.length).toBe(0)
      return
    }

    const res = await api(t.baseUrl, `/api/matches/demo/archive/${detailed.gameNumber}`)
    expect(res.status).toBe(200)
    const game = res.data.game
    expect(game.gameNumber).toBe(detailed.gameNumber)
    expect(game.hasScorecard).toBe(true)
    expect(game.balls.length).toBeGreaterThan(0)
    expect(game.playerOfTheMatch).toBeTruthy()
    expect(game.gameNumber).toBeLessThan(res.data.match.cycle)

    for (let i = 1; i < game.balls.length; i += 1) {
      expect(game.balls[i].seq).toBeGreaterThan(game.balls[i - 1].seq)
    }

    for (const innings of game.innings) {
      expect(innings.scorecard).toBeTruthy()
      expect(innings.scorecard.batting.length).toBeGreaterThan(0)
      expect(innings.scorecard.bowling.length).toBeGreaterThan(0)
      expect(innings.overByOver.length).toBeGreaterThan(0)
      const overRuns = innings.overByOver.reduce((sum: number, over: any) => sum + over.runs, 0)
      expect(overRuns).toBe(innings.runs)
      expect(innings.overByOver.at(-1).cumulativeRuns).toBe(innings.runs)
    }

    const firstInningsBalls = game.balls.filter((ball: any) => ball.innings === 1)
    expect(firstInningsBalls.every((ball: any) => ball.matchId === 'demo')).toBe(true)
  })

  it('keeps summary-only games readable from innings rows and AI summaries', async () => {
    const archive = await api(t.baseUrl, '/api/matches/demo/archive?limit=200')
    const summaryOnly = archive.data.games.find((game: any) => !game.hasScorecard)
    if (!summaryOnly) return

    const res = await api(t.baseUrl, `/api/matches/demo/archive/${summaryOnly.gameNumber}`)
    expect(res.status).toBe(200)
    const game = res.data.game
    expect(game.hasScorecard).toBe(false)
    expect(game.balls).toEqual([])
    expect(game.playerOfTheMatch).toBeNull()
    for (const innings of game.innings) {
      expect(innings.scorecard).toBeNull()
      expect(inningScoreComplete(innings)).toBe(true)
      expect(innings.summary || innings.highlights.length > 0).toBeTruthy()
    }
  })

  it('rejects the live game and unknown games', async () => {
    const state = await api(t.baseUrl, '/api/matches/demo')
    const liveCycle = state.data.match.cycle

    const live = await api(t.baseUrl, `/api/matches/demo/archive/${liveCycle}`)
    expect(live.status).toBe(409)
    expect(live.data.code).toBe('GAME_IS_LIVE')
    expect(live.data.liveGameNumber).toBe(liveCycle)

    const future = await api(t.baseUrl, `/api/matches/demo/archive/${liveCycle + 500}`)
    expect(future.status).toBe(404)
    expect(future.data.code).toBe('GAME_NOT_FOUND')

    const malformed = await api(t.baseUrl, '/api/matches/demo/archive/not-a-game')
    expect(malformed.status).toBe(404)

    const unknownMatch = await api(t.baseUrl, '/api/matches/nope/archive')
    expect(unknownMatch.status).toBe(404)
  })
})

function inningScoreComplete(innings: any): boolean {
  return (
    typeof innings.runs === 'number' &&
    typeof innings.wickets === 'number' &&
    typeof innings.overs === 'string' &&
    typeof innings.battingTeam === 'string' &&
    typeof innings.bowlingTeam === 'string'
  )
}
