import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { adminLogin, api, getState, signupFan, startTestApp, stepBall, type TestApp } from './helpers'

let t: TestApp
let adminToken: string

beforeAll(async () => {
  t = await startTestApp()
  adminToken = (await adminLogin(t.baseUrl)).token
}, 30_000)

afterAll(async () => {
  await t.bundle.close()
}, 30_000)

describe('match forecast', () => {
  it('projects the current innings and win probability from live state', async () => {
    // Freeze the shared match so both forecasts see the same ball state.
    await api(t.baseUrl, '/api/matches/demo/simulate', {
      method: 'POST',
      token: adminToken,
      body: { action: 'stop' },
    })
    try {
      await assertForecastIsDeterministic()
    } finally {
      await api(t.baseUrl, '/api/matches/demo/simulate', {
        method: 'POST',
        token: adminToken,
        body: { action: 'start' },
      })
    }
  })

  async function assertForecastIsDeterministic() {
    const res = await api(t.baseUrl, '/api/matches/demo/forecast')
    expect(res.status).toBe(200)
    const forecast = res.data
    expect(forecast.winProbability.teamA + forecast.winProbability.teamB).toBe(100)
    expect(forecast.winProbability.teamA).toBeGreaterThanOrEqual(0)
    expect(forecast.winProbability.teamA).toBeLessThanOrEqual(100)
    expect(forecast.projected.low).toBeLessThanOrEqual(forecast.projected.runs)
    expect(forecast.projected.high).toBeGreaterThanOrEqual(forecast.projected.runs)
    expect(forecast.samples).toBe(2000)
    expect(typeof forecast.headline).toBe('string')
    expect(forecast.headline.length).toBeGreaterThan(10)

    const again = await api(t.baseUrl, '/api/matches/demo/forecast')
    expect(again.status).toBe(200)
    expect(again.data.winProbability).toEqual(forecast.winProbability)
    expect(again.data.projected.runs).toBe(forecast.projected.runs)
  }

  it('returns 404 for an unknown match', async () => {
    const res = await api(t.baseUrl, '/api/matches/nope/forecast')
    expect(res.status).toBe(404)
  })
})

describe('call it with the crowd', () => {
  it('serves the winner and over questions and accepts one call per fan', async () => {
    const state = await getState(t.baseUrl)
    const res = await api(t.baseUrl, '/api/matches/demo/crowd')
    expect(res.status).toBe(200)
    const winner = res.data.winner
    const spotlight = res.data.spotlight
    expect(winner).toBeTruthy()
    expect(spotlight).toBeTruthy()
    expect(winner.question).toBe(`Who wins Game ${state.live.cycle}?`)
    expect(spotlight.question).toContain(`Over ${state.live.over + 1}`)
    expect(winner.status).toBe('open')
    expect(spotlight.status).toBe('open')
    expect(winner.options.map((option: any) => option.id)).toEqual(expect.arrayContaining(['a', 'b']))
    expect(spotlight.options.length).toBeGreaterThanOrEqual(2)

    const anonymous = await api(t.baseUrl, `/api/matches/demo/crowd/${winner.id}/call`, {
      method: 'POST',
      body: { optionId: 'a' },
    })
    expect(anonymous.status).toBe(401)

    const fan = await signupFan(t.baseUrl, 'Crowd Fan')
    const invalid = await api(t.baseUrl, `/api/matches/demo/crowd/${winner.id}/call`, {
      method: 'POST',
      token: fan.token,
      body: { optionId: 'nope' },
    })
    expect(invalid.status).toBe(400)

    const first = await api(t.baseUrl, `/api/matches/demo/crowd/${winner.id}/call`, {
      method: 'POST',
      token: fan.token,
      body: { optionId: 'a' },
    })
    expect(first.status).toBe(200)
    expect(first.data.question.myCall).toBe('a')
    expect(first.data.question.totalCalls).toBeGreaterThanOrEqual(1)
    const picked = first.data.question.options.find((option: any) => option.id === 'a')
    expect(picked.votes).toBeGreaterThanOrEqual(1)

    const duplicate = await api(t.baseUrl, `/api/matches/demo/crowd/${winner.id}/call`, {
      method: 'POST',
      token: fan.token,
      body: { optionId: 'b' },
    })
    expect(duplicate.status).toBe(409)
    expect(duplicate.data.code).toBe('ALREADY_CALLED')

    const shared = await api(t.baseUrl, '/api/matches/demo/crowd')
    expect(shared.data.winner.totalCalls).toBeGreaterThanOrEqual(first.data.question.totalCalls)
    expect(shared.data.winner.options.find((option: any) => option.id === 'a').votes).toBeGreaterThanOrEqual(1)
  })

  it('settles the over question from stored balls, awards points and rejects late calls', async () => {
    const stop = await api(t.baseUrl, '/api/matches/demo/simulate', {
      method: 'POST',
      token: adminToken,
      body: { action: 'stop' },
    })
    expect(stop.status).toBe(200)

    try {
      const startState = await getState(t.baseUrl)
      const before = await api(t.baseUrl, '/api/matches/demo/crowd')
      const question = before.data.spotlight
      expect(question.status).toBe('open')

      const fan = await signupFan(t.baseUrl, 'Settled Fan')
      const pick = question.options[0].id
      const call = await api(t.baseUrl, `/api/matches/demo/crowd/${question.id}/call`, {
        method: 'POST',
        token: fan.token,
        body: { optionId: pick },
      })
      expect(call.status).toBe(200)

      let movedOn = false
      for (let step = 0; step < 16 && !movedOn; step += 1) {
        await stepBall(t.baseUrl, adminToken)
        const next = await getState(t.baseUrl)
        movedOn =
          next.live.cycle !== startState.live.cycle ||
          next.live.innings !== startState.live.innings ||
          next.live.over !== startState.live.over
      }
      expect(movedOn).toBe(true)

      const refreshed = await api(t.baseUrl, '/api/matches/demo/crowd', { token: fan.token })
      const resolved = refreshed.data.recent.find((item: any) => item.id === question.id)
      expect(resolved).toBeTruthy()
      expect(resolved.status).toBe('closed')
      expect(resolved.resultLabel).toMatch(/Over/i)
      expect(resolved.options.filter((option: any) => option.isCorrect)).toHaveLength(1)
      expect(resolved.myCall).toBe(pick)
      expect(resolved.myScored).toBe(true)
      expect([0, 3, 10]).toContain(resolved.myPoints)

      const lateFan = await signupFan(t.baseUrl, 'Late Caller')
      const closedCall = await api(t.baseUrl, `/api/matches/demo/crowd/${question.id}/call`, {
        method: 'POST',
        token: lateFan.token,
        body: { optionId: question.options[question.options.length - 1].id },
      })
      expect(closedCall.status).toBe(409)
      expect(closedCall.data.code).toBe('QUESTION_CLOSED')
    } finally {
      await api(t.baseUrl, '/api/matches/demo/simulate', {
        method: 'POST',
        token: adminToken,
        body: { action: 'start' },
      })
    }
  })
})
