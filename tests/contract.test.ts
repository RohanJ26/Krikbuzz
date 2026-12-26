import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { config } from '../server/config'
import {
  adminLogin,
  api,
  ensureUpcoming,
  getState,
  signupFan,
  startTestApp,
  stepBall,
  uniqueEmail,
  type TestApp,
} from './helpers'

let t: TestApp

beforeAll(async () => {
  t = await startTestApp()
}, 30_000)

afterAll(async () => {
  await t.bundle.close()
}, 30_000)

describe('required contract: health, matches and sequenced balls', () => {
  it('GET /api/health returns { status: "ok" }', async () => {
    const res = await api(t.baseUrl, '/api/health')
    expect(res.status).toBe(200)
    expect(res.data).toEqual({ status: 'ok' })
  })

  it('lists the demo match and exposes a consistent live state', async () => {
    const matches = await api(t.baseUrl, '/api/matches')
    expect(matches.status).toBe(200)
    expect(Array.isArray(matches.data.matches)).toBe(true)
    const demo = matches.data.matches.find((m: any) => m.id === 'demo')
    expect(demo).toBeTruthy()
    expect(demo.live).toMatchObject({ matchId: 'demo' })
    expect(demo.live.overs).toMatch(/^\d+\.\d$/)

    const state = await getState(t.baseUrl)
    expect(state.match.id).toBe('demo')
    expect(state.live.runs).toBeGreaterThanOrEqual(0)
    expect(state.live.wickets).toBeLessThanOrEqual(state.match.wicketsPerInnings)
    expect(state.live.overs).toMatch(/^\d+\.\d$/)
    expect(Array.isArray(state.recentBalls)).toBe(true)
    expect(Array.isArray(state.leaderboard)).toBe(true)
    expect(Array.isArray(state.scorecard.batting)).toBe(true)
  })

  it('returns every ball after since, in ascending seq order', async () => {
    const all = await api(t.baseUrl, '/api/matches/demo/balls?since=0')
    expect(all.status).toBe(200)
    const balls: any[] = all.data.balls
    expect(balls.length).toBeGreaterThan(0)
    for (let i = 1; i < balls.length; i += 1) {
      expect(balls[i].seq).toBeGreaterThan(balls[i - 1].seq)
    }
    const last = balls[balls.length - 1]
    const after = await api(t.baseUrl, `/api/matches/demo/balls?since=${last.seq}`)
    for (const ball of after.data.balls) expect(ball.seq).toBeGreaterThan(last.seq)
    const capped = await api(t.baseUrl, '/api/matches/demo/balls?since=999999999')
    expect(capped.data.balls).toEqual([])
  })

  it('returns 404 for an unknown match', async () => {
    const res = await api(t.baseUrl, '/api/matches/nope/balls?since=0')
    expect(res.status).toBe(404)
  })
})

describe('M1 auth and roles', () => {
  it('signs up, logs in and resolves the current user', async () => {
    const email = uniqueEmail('auth')
    const signup = await api(t.baseUrl, '/api/auth/signup', {
      method: 'POST',
      body: { email, password: 'Cricket@123', name: 'Auth Tester' },
    })
    expect(signup.status).toBe(201)
    expect(typeof signup.data.token).toBe('string')
    expect(signup.data.user).toMatchObject({ email, name: 'Auth Tester', role: 'fan' })
    expect(signup.data.user.password_hash).toBeUndefined()

    const duplicate = await api(t.baseUrl, '/api/auth/signup', {
      method: 'POST',
      body: { email, password: 'Cricket@123', name: 'Again' },
    })
    expect(duplicate.status).toBe(409)

    const invalid = await api(t.baseUrl, '/api/auth/signup', {
      method: 'POST',
      body: { email: 'not-an-email', password: '123' },
    })
    expect(invalid.status).toBe(400)

    const badLogin = await api(t.baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { email, password: 'wrong-password' },
    })
    expect(badLogin.status).toBe(401)

    const login = await api(t.baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { email, password: 'Cricket@123' },
    })
    expect(login.status).toBe(200)
    expect(typeof login.data.token).toBe('string')

    const me = await api(t.baseUrl, '/api/auth/me', { token: login.data.token })
    expect(me.status).toBe(200)
    expect(me.data.user.email).toBe(email)

    const anonymous = await api(t.baseUrl, '/api/auth/me')
    expect(anonymous.status).toBe(401)

    const tampered = await api(t.baseUrl, '/api/auth/me', { token: `${login.data.token}x` })
    expect(tampered.status).toBe(401)
  })

  it('enforces fan vs admin roles on the server', async () => {
    const fan = await signupFan(t.baseUrl, 'Role Fan')
    const fanAttempt = await api(t.baseUrl, '/api/matches/demo/simulate', {
      method: 'POST',
      token: fan.token,
      body: { action: 'step' },
    })
    expect(fanAttempt.status).toBe(403)
    expect(fanAttempt.data.code).toBe('FORBIDDEN')

    const anonymous = await api(t.baseUrl, '/api/matches/demo/simulate', {
      method: 'POST',
      body: { action: 'step' },
    })
    expect(anonymous.status).toBe(401)

    const admin = await adminLogin(t.baseUrl)
    expect(admin.user.role).toBe('admin')
    const before = await getState(t.baseUrl)
    const step = await api(t.baseUrl, '/api/matches/demo/simulate', {
      method: 'POST',
      token: admin.token,
      body: { action: 'step' },
    })
    expect(step.status).toBe(200)
    expect(step.data).toMatchObject({ ok: true, action: 'step', queued: true })
    expect(step.data.simulationEnabled).toBeUndefined()

    const badAction = await api(t.baseUrl, '/api/matches/demo/simulate', {
      method: 'POST',
      token: admin.token,
      body: { action: 'explode' },
    })
    expect(badAction.status).toBe(400)

    const balls = await api(t.baseUrl, `/api/matches/demo/balls?since=${before.recentBalls.at(-1)?.seq ?? 0}`)
    expect(balls.data.balls.length).toBeGreaterThanOrEqual(1)
  })
})

describe('M4 call it with the crowd: rotating questions, scoring and leaderboard', () => {
  it('locks one call per fan, rotates the question each over and awards points when the over ends', async () => {
    const admin = await adminLogin(t.baseUrl)
    const fan = await signupFan(t.baseUrl, 'Caller')

    // Pause automatic bowling so calls can be tested deterministically; forced admin steps still work.
    const pause = await api(t.baseUrl, '/api/matches/demo/simulate', {
      method: 'POST',
      token: admin.token,
      body: { action: 'stop' },
    })
    expect(pause.status).toBe(200)

    try {
      const crowd = await api(t.baseUrl, '/api/matches/demo/crowd')
      expect(crowd.status).toBe(200)
      const question = crowd.data.spotlight
      const winner = crowd.data.winner
      expect(question.kind).not.toBe('winner')
      expect(question.status).toBe('open')
      expect([2, 3]).toContain(question.options.length)
      expect(crowd.data.scoring).toEqual({ correct: 10, close: 3 })
      expect(winner).toBeTruthy()
      expect(winner.options.map((option: any) => option.id)).toEqual(expect.arrayContaining(['a', 'b']))

      const anonymous = await api(t.baseUrl, `/api/matches/demo/crowd/${question.id}/call`, {
        method: 'POST',
        body: { optionId: question.options[0].id },
      })
      expect(anonymous.status).toBe(401)

      const invalid = await api(t.baseUrl, `/api/matches/demo/crowd/${question.id}/call`, {
        method: 'POST',
        token: fan.token,
        body: { optionId: '20+' },
      })
      expect(invalid.status).toBe(400)

      const missing = await api(t.baseUrl, '/api/matches/demo/crowd/999999999/call', {
        method: 'POST',
        token: fan.token,
        body: { optionId: question.options[0].id },
      })
      expect(missing.status).toBe(404)
      expect(missing.data.code).toBe('QUESTION_NOT_FOUND')

      const pick = question.options[0].id
      const locked = await api(t.baseUrl, `/api/matches/demo/crowd/${question.id}/call`, {
        method: 'POST',
        token: fan.token,
        body: { optionId: pick },
      })
      expect(locked.status).toBe(200)
      expect(locked.data.question.myCall).toBe(pick)
      expect(locked.data.question.myPoints).toBeNull()
      expect(locked.data.question.totalCalls).toBeGreaterThanOrEqual(1)
      const pickedOption = locked.data.question.options.find((option: any) => option.id === pick)
      expect(pickedOption.votes).toBeGreaterThanOrEqual(1)

      const duplicate = await api(t.baseUrl, `/api/matches/demo/crowd/${question.id}/call`, {
        method: 'POST',
        token: fan.token,
        body: { optionId: question.options[question.options.length - 1].id },
      })
      expect(duplicate.status).toBe(409)
      expect(duplicate.data.code).toBe('ALREADY_CALLED')

      // Step forced deliveries until the over settles and the next, different question opens.
      const kindsSeen = new Set<string>([question.kind])
      let settled: any = null
      for (let step = 0; step < 16 && !settled; step += 1) {
        await stepBall(t.baseUrl, admin.token)
        const after = await api(t.baseUrl, '/api/matches/demo/crowd', { token: fan.token })
        expect(after.status).toBe(200)
        kindsSeen.add(after.data.spotlight.kind)
        settled = after.data.recent.find((item: any) => item.id === question.id) ?? null
      }
      expect(settled).toBeTruthy()
      expect(settled.status).toBe('closed')
      expect(settled.resultLabel).toBeTruthy()
      expect(settled.options.filter((option: any) => option.isCorrect)).toHaveLength(1)
      expect(settled.myCall).toBe(pick)
      expect(settled.myScored).toBe(true)
      expect([0, 3, 10]).toContain(settled.myPoints)
      expect(kindsSeen.size).toBeGreaterThan(1)

      const late = await api(t.baseUrl, `/api/matches/demo/crowd/${question.id}/call`, {
        method: 'POST',
        token: fan.token,
        body: { optionId: pick },
      })
      expect(late.status).toBe(409)
      expect(late.data.code).toBe('QUESTION_CLOSED')

      const board = await api(t.baseUrl, '/api/matches/demo/leaderboard')
      expect(board.status).toBe(200)
      const entry = board.data.leaderboard.find((row: any) => row.userId === fan.user.id)
      expect(entry).toBeTruthy()
      expect(entry.points).toBeGreaterThanOrEqual(settled.myPoints)
      expect(entry.callsScored).toBeGreaterThanOrEqual(1)
    } finally {
      await api(t.baseUrl, '/api/matches/demo/simulate', {
        method: 'POST',
        token: admin.token,
        body: { action: 'start' },
      })
    }
  }, 30_000)
})

describe('required contract: POST /api/matches/:id/predictions', () => {
  it('locks one upcoming-over bucket call per fan, scores it when the over ends and feeds the leaderboard', async () => {
    const admin = await adminLogin(t.baseUrl)
    const fan = await signupFan(t.baseUrl, 'Predictor')

    const pause = await api(t.baseUrl, '/api/matches/demo/simulate', {
      method: 'POST',
      token: admin.token,
      body: { action: 'stop' },
    })
    expect(pause.status).toBe(200)

    try {
      const state = await ensureUpcoming(t.baseUrl, admin.token)
      expect(state.upcomingOver).toBeTruthy()
      const upcoming = state.upcomingOver
      const cycle = state.live.cycle

      const anonymous = await api(t.baseUrl, '/api/matches/demo/predictions', {
        method: 'POST',
        body: { innings: upcoming.innings, over: upcoming.over, bucket: '6-10' },
      })
      expect(anonymous.status).toBe(401)

      const badBucket = await api(t.baseUrl, '/api/matches/demo/predictions', {
        method: 'POST',
        token: fan.token,
        body: { innings: upcoming.innings, over: upcoming.over, bucket: '12-15' },
      })
      expect(badBucket.status).toBe(400)

      const wrongOver = await api(t.baseUrl, '/api/matches/demo/predictions', {
        method: 'POST',
        token: fan.token,
        body: { innings: upcoming.innings, over: upcoming.over + 1, bucket: '6-10' },
      })
      expect(wrongOver.status).toBe(409)
      expect(wrongOver.data.code).toBe('WRONG_OVER')

      const view = await api(t.baseUrl, '/api/matches/demo/predictions', { token: fan.token })
      expect(view.status).toBe(200)
      expect(view.data.upcomingOver).toEqual(upcoming)
      expect(view.data.buckets.map((bucket: any) => bucket.id)).toEqual(['0-5', '6-10', '11+'])
      expect(view.data.scoring).toEqual({ correct: 10, close: 3 })
      expect(view.data.prediction).toBeNull()

      const pick = '6-10'
      const created = await api(t.baseUrl, '/api/matches/demo/predictions', {
        method: 'POST',
        token: fan.token,
        body: { innings: upcoming.innings, over: upcoming.over, bucket: pick },
      })
      expect(created.status).toBe(201)
      expect(created.data.prediction).toMatchObject({
        innings: upcoming.innings,
        over: upcoming.over,
        bucket: pick,
        points: null,
        scoredAt: null,
      })
      expect(created.data.upcomingOver).toEqual(upcoming)

      const duplicate = await api(t.baseUrl, '/api/matches/demo/predictions', {
        method: 'POST',
        token: fan.token,
        body: { innings: upcoming.innings, over: upcoming.over, bucket: '0-5' },
      })
      expect(duplicate.status).toBe(409)
      expect(duplicate.data.code).toBe('ALREADY_PREDICTED')

      const viewAfter = await api(t.baseUrl, '/api/matches/demo/predictions', { token: fan.token })
      expect(viewAfter.data.prediction.bucket).toBe(pick)

      // Step forced deliveries until the target over has been bowled and the match has moved on.
      let finished = false
      for (let step = 0; step < 48 && !finished; step += 1) {
        await stepBall(t.baseUrl, admin.token)
        const current = await getState(t.baseUrl)
        finished =
          current.live.cycle !== cycle ||
          current.live.innings > upcoming.innings ||
          (current.live.innings === upcoming.innings && current.live.over > upcoming.over)
      }
      expect(finished).toBe(true)

      const mine = await api(t.baseUrl, '/api/matches/demo/predictions/mine', { token: fan.token })
      const stored = mine.data.predictions.find(
        (item: any) => item.cycle === cycle && item.innings === upcoming.innings && item.over === upcoming.over,
      )
      expect(stored).toBeTruthy()
      expect(stored.bucket).toBe(pick)
      expect(stored.scoredAt).toBeTruthy()

      const balls = await api(t.baseUrl, '/api/matches/demo/balls?since=0')
      const overRuns = balls.data.balls
        .filter(
          (ball: any) => ball.cycle === cycle && ball.innings === upcoming.innings && ball.over === upcoming.over,
        )
        .reduce((sum: number, ball: any) => sum + ball.totalRuns, 0)
      const correctBucket = overRuns <= 5 ? '0-5' : overRuns <= 10 ? '6-10' : '11+'
      const isClose = correctBucket === '6-10' ? pick !== '6-10' : pick === '6-10'
      const expectedPoints = pick === correctBucket ? 10 : isClose ? 3 : 0
      expect(stored.points).toBe(expectedPoints)

      const late = await api(t.baseUrl, '/api/matches/demo/predictions', {
        method: 'POST',
        token: fan.token,
        body: { innings: upcoming.innings, over: upcoming.over, bucket: pick },
      })
      expect(late.status).toBe(409)

      const board = await api(t.baseUrl, '/api/matches/demo/leaderboard')
      expect(board.status).toBe(200)
      const entry = board.data.leaderboard.find((row: any) => row.userId === fan.user.id)
      expect(entry).toBeTruthy()
      expect(entry.points).toBe(expectedPoints)
      expect(entry.callsScored).toBe(1)
    } finally {
      await api(t.baseUrl, '/api/matches/demo/simulate', {
        method: 'POST',
        token: admin.token,
        body: { action: 'start' },
      })
    }
  }, 60_000)
})

describe('M5 fan chat with rate limits and moderation', () => {
  it('requires auth, stores messages and blocks abuse with 422', async () => {
    const fan = await signupFan(t.baseUrl, 'Chat Fan')

    const anonymous = await api(t.baseUrl, '/api/matches/demo/chat', {
      method: 'POST',
      body: { text: 'hello' },
    })
    expect(anonymous.status).toBe(401)

    const empty = await api(t.baseUrl, '/api/matches/demo/chat', { method: 'POST', token: fan.token, body: { text: '   ' } })
    expect(empty.status).toBe(400)

    const tooLong = await api(t.baseUrl, '/api/matches/demo/chat', {
      method: 'POST',
      token: fan.token,
      body: { text: 'a'.repeat(401) },
    })
    expect(tooLong.status).toBe(400)

    const ok = await api(t.baseUrl, '/api/matches/demo/chat', {
      method: 'POST',
      token: fan.token,
      body: { text: 'What an over, Meteors are flying' },
    })
    expect(ok.status).toBe(201)
    expect(ok.data.message).toMatchObject({ userName: 'Chat Fan', text: 'What an over, Meteors are flying' })

    const history = await api(t.baseUrl, '/api/matches/demo/chat')
    expect(history.status).toBe(200)
    expect(history.data.messages.some((m: any) => m.id === ok.data.message.id)).toBe(true)

    const blocked = await api(t.baseUrl, '/api/matches/demo/chat', {
      method: 'POST',
      token: fan.token,
      body: { text: 'you are an idiot' },
    })
    expect(blocked.status).toBe(422)
    expect(blocked.data.code).toBe('MODERATION_BLOCKED')
  })

  it('allows 5 messages per 10 seconds per fan and rejects the 6th with 429', async () => {
    const fan = await signupFan(t.baseUrl, 'Rapid Fan')
    const texts = ['Crowd is loud', 'Big over coming', 'Tight line from the bowler', 'Come on Meteors', 'What a shot']
    for (const text of texts) {
      const res = await api(t.baseUrl, '/api/matches/demo/chat', {
        method: 'POST',
        token: fan.token,
        body: { text: `${text} ${Math.random().toString(36).slice(2, 6)}` },
      })
      expect(res.status).toBe(201)
    }
    const sixth = await api(t.baseUrl, '/api/matches/demo/chat', {
      method: 'POST',
      token: fan.token,
      body: { text: 'One message too many' },
    })
    expect(sixth.status).toBe(429)
    expect(sixth.data.code).toBe('RATE_LIMITED')
    expect(Number(sixth.headers.get('retry-after'))).toBeGreaterThan(0)
  })
})

describe('M6 grounded Ask the match', () => {
  it('answers from stored data and refuses what the data cannot answer', async () => {
    const state = await getState(t.baseUrl)

    const live = await api(t.baseUrl, '/api/matches/demo/ask', {
      method: 'POST',
      body: { question: 'Who is batting right now?' },
    })
    expect(live.status).toBe(200)
    expect(['ai', 'local']).toContain(live.data.engine)
    expect(live.data.answer).toContain(state.live.striker)

    const scorer = await api(t.baseUrl, '/api/matches/demo/ask', {
      method: 'POST',
      body: { question: 'Who is the top scorer?' },
    })
    expect(scorer.status).toBe(200)
    expect(scorer.data.answer.length).toBeGreaterThan(10)
    expect(scorer.data.answer.toLowerCase()).toMatch(/runs|score/)

    const refusal = await api(t.baseUrl, '/api/matches/demo/ask', {
      method: 'POST',
      body: { question: 'What is the weather in Mumbai tomorrow?' },
    })
    expect(refusal.status).toBe(200)
    expect(refusal.data.answer).toMatch(/only answer questions using this match/i)

    const missing = await api(t.baseUrl, '/api/matches/demo/ask', { method: 'POST', body: { question: '' } })
    expect(missing.status).toBe(400)

    const unknown = await api(t.baseUrl, '/api/matches/unknown/ask', {
      method: 'POST',
      body: { question: 'Who is batting?' },
    })
    expect(unknown.status).toBe(404)

    expect(uniqueEmail('smoke')).toContain('@krikbuzz.test')
    expect(config.matchId).toBe('demo')
  })
})

describe('M7 input validation and security headers', () => {
  it('rejects malformed requests and sends baseline security headers', async () => {
    const invalid = await api(t.baseUrl, '/api/auth/signup', { method: 'POST', body: { email: 'x', password: '1' } })
    expect(invalid.status).toBe(400)
    expect(invalid.data.code).toBe('VALIDATION')

    const health = await api(t.baseUrl, '/api/health')
    expect(health.headers.get('x-content-type-options')).toBe('nosniff')
    expect(health.headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin')
  })
})
