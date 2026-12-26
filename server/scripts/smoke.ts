import WebSocket from 'ws'

const base = (process.env.SMOKE_BASE_URL || process.env.BASE_URL || 'http://localhost:3000').replace(/\/+$/, '')
const wsBase = base.replace(/^http/, 'ws')

type Check = { name: string; ok: boolean; detail: string }
const checks: Check[] = []

function record(name: string, ok: boolean, detail: string): void {
  checks.push({ name, ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name} — ${detail}`)
}

async function json<T = any>(path: string, init?: RequestInit): Promise<{ status: number; data: T }> {
  const response = await fetch(`${base}${path}`, {
    ...init,
    headers: { Accept: 'application/json', ...(init?.body ? { 'Content-Type': 'application/json' } : {}), ...(init?.headers ?? {}) },
  })
  let data: any = null
  try {
    data = await response.json()
  } catch {
    data = null
  }
  return { status: response.status, data: data as T }
}

function waitForBall(since: number, timeoutMs: number): Promise<{ seq: number; ms: number }> {
  return new Promise((resolve, reject) => {
    const startedAt = Date.now()
    const ws = new WebSocket(`${wsBase}/ws?matchId=demo&since=${since}`)
    const timer = setTimeout(() => {
      ws.terminate()
      reject(new Error(`No ball received over WebSocket within ${timeoutMs}ms (is the simulator running?)`))
    }, timeoutMs)
    const done = (value: { seq: number; ms: number }) => {
      clearTimeout(timer)
      ws.close()
      resolve(value)
    }
    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(String(raw)) as { type?: string; seq?: number }
        if (msg.type === 'ball' && typeof msg.seq === 'number' && msg.seq > since) {
          done({ seq: msg.seq, ms: Date.now() - startedAt })
        }
      } catch {
        // ignore
      }
    })
    ws.on('error', (err) => {
      clearTimeout(timer)
      reject(err)
    })
  })
}

async function main(): Promise<void> {
  console.log(`Krikbuzz smoke check → ${base}\n`)

  const health = await json('/api/health')
  record('health', health.status === 200 && health.data?.status === 'ok', JSON.stringify(health.data))

  const matches = await json('/api/matches')
  const demo = matches.data?.matches?.find((m: any) => m.id === 'demo')
  record('matches list', matches.status === 200 && Boolean(demo), demo ? `${demo.title} · ${demo.live?.runs}/${demo.live?.wickets}` : 'demo missing')

  const email = `smoke-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@krikbuzz.test`
  const signup = await json('/api/auth/signup', {
    method: 'POST',
    body: JSON.stringify({ email, password: 'Cricket@123', name: 'Smoke Fan' }),
  })
  const token: string | undefined = signup.data?.token
  record('auth signup', signup.status === 201 && Boolean(token), signup.data?.user ? `${signup.data.user.name} (${signup.data.user.role})` : `status ${signup.status}`)

  const state = await json('/api/matches/demo')
  record('match state', state.status === 200 && state.data?.live?.matchId === 'demo', `overs ${state.data?.live?.overs}`)

  const balls = await json('/api/matches/demo/balls?since=0')
  const lastSeq: number = balls.data?.balls?.at(-1)?.seq ?? 0
  record('sequenced balls', balls.status === 200 && Array.isArray(balls.data?.balls), `${balls.data?.balls?.length ?? 0} balls, last seq ${lastSeq}`)

  const asks = await json('/api/matches/demo/ask', {
    method: 'POST',
    body: JSON.stringify({ question: 'Who is batting right now?' }),
  })
  const striker: string | undefined = state.data?.live?.striker
  const answer: string = asks.data?.answer ?? ''
  record('ask the match', asks.status === 200 && Boolean(striker) && answer.includes(striker!), answer.slice(0, 110))

  if (token) {
    const crowd = await json('/api/matches/demo/crowd', { headers: { Authorization: `Bearer ${token}` } })
    const spotlight = crowd.data?.spotlight
    record(
      'call it with the crowd',
      crowd.status === 200 && Boolean(spotlight?.id) && Array.isArray(spotlight?.options),
      spotlight ? `${spotlight.question} (${spotlight.options.length} options)` : `status ${crowd.status}`,
    )
  }

  try {
    const ball = await waitForBall(lastSeq, 12_000)
    record('websocket live ball', true, `seq ${ball.seq} arrived ${ball.ms}ms after connect`)
  } catch (err) {
    record('websocket live ball', false, (err as Error).message)
  }

  const failed = checks.filter((check) => !check.ok)
  console.log(`\n${checks.length - failed.length}/${checks.length} checks passed`)
  if (failed.length > 0) process.exit(1)
}

main().catch((err) => {
  console.error('Smoke check failed:', (err as Error).message)
  process.exit(1)
})
