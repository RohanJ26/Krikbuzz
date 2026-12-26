import WebSocket from 'ws'

const base = (process.env.LOADTEST_BASE_URL || process.env.BASE_URL || 'http://localhost:3000').replace(/\/+$/, '')
const wsBase = base.replace(/^http/, 'ws')
const clients = Math.max(1, Number(process.env.CLIENTS ?? 50))
const ballsToWatch = Math.max(1, Number(process.env.BALLS ?? 4))
const timeoutMs = Number(process.env.LOADTEST_TIMEOUT_MS ?? 60_000)

type BallArrival = { seq: number; at: number }

type Client = {
  id: number
  ws: WebSocket
  synced: boolean
  arrivals: Map<number, BallArrival>
  connectedAt: number
}

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))
  return sorted[index]
}

async function main(): Promise<void> {
  const health = await fetch(`${base}/api/health`).then((res) => res.json() as Promise<{ status: string }>)
  if (health.status !== 'ok') throw new Error('Server health check failed')

  const balls = (await fetch(`${base}/api/matches/demo/balls?since=0`).then((res) => res.json())) as {
    balls: Array<{ seq: number }>
  }
  const baseSeq = balls.balls.at(-1)?.seq ?? 0
  console.log(`Krikbuzz load test → ${base}`)
  console.log(`${clients} WebSocket fans, watching ${ballsToWatch} live balls from seq ${baseSeq}\n`)

  const startedAt = Date.now()
  const pool: Client[] = []

  const connect = (id: number) =>
    new Promise<Client>((resolve, reject) => {
      const ws = new WebSocket(`${wsBase}/ws?matchId=demo&since=${baseSeq}`)
      const client: Client = { id, ws, synced: false, arrivals: new Map(), connectedAt: Date.now() }
      const timer = setTimeout(() => reject(new Error(`Client ${id} did not sync in time`)), 30_000)
      ws.on('open', () => {
        // Connected; wait for the synced frame below.
      })
      ws.on('message', (raw) => {
        let msg: any
        try {
          msg = JSON.parse(String(raw))
        } catch {
          return
        }
        if (msg.type === 'synced') {
          client.synced = true
          clearTimeout(timer)
          resolve(client)
          return
        }
        if (msg.type === 'ball' && typeof msg.seq === 'number' && msg.seq > baseSeq) {
          if (!client.arrivals.has(msg.seq)) {
            client.arrivals.set(msg.seq, { seq: msg.seq, at: Date.now() })
          }
        }
      })
      ws.on('error', (err) => {
        clearTimeout(timer)
        reject(err)
      })
      pool.push(client)
    })

  const connectResults = await Promise.allSettled(Array.from({ length: clients }, (_, index) => connect(index)))
  const failedConnections = connectResults.filter((result) => result.status === 'rejected')
  if (failedConnections.length > 0) {
    console.error(`${failedConnections.length} clients failed to connect/sync`)
    for (const client of pool) client.ws.terminate()
    process.exit(1)
  }
  const connected = pool.filter((client) => client.synced)
  const connectMs = Date.now() - startedAt
  const allSyncedAt = Date.now()
  console.log(`All ${connected.length} clients connected and synced in ${connectMs}ms`)

  // Watch only balls that land after every client is synced, so replay traffic
  // from the connection handshake is not counted as live fan-out.
  const deadline = Date.now() + timeoutMs
  let watchedSeqs: number[] = []
  while (Date.now() < deadline) {
    const counts = new Map<number, number>()
    for (const client of connected) {
      for (const seq of client.arrivals.keys()) counts.set(seq, (counts.get(seq) ?? 0) + 1)
    }
    const complete = Array.from(counts.entries())
      .filter(([, count]) => count === connected.length)
      .map(([seq]) => seq)
      .filter((seq) =>
        connected.every((client) => {
          const arrival = client.arrivals.get(seq)
          return arrival != null && arrival.at >= allSyncedAt
        }),
      )
      .sort((a, b) => a - b)
    if (complete.length >= ballsToWatch) {
      watchedSeqs = complete.slice(0, ballsToWatch)
      break
    }
    await new Promise((resolve) => setTimeout(resolve, 250))
  }

  if (watchedSeqs.length === 0) {
    console.error('No balls reached every client before the timeout. Is the demo simulator running?')
    for (const client of pool) client.ws.terminate()
    process.exit(1)
  }

  const spreads: number[] = []
  const lines: string[] = []
  let missedTotal = 0

  for (const seq of watchedSeqs) {
    const arrivals = connected
      .map((client) => client.arrivals.get(seq))
      .filter((arrival): arrival is BallArrival => Boolean(arrival))
    const missed = connected.length - arrivals.length
    missedTotal += missed
    const min = Math.min(...arrivals.map((a) => a.at))
    const max = Math.max(...arrivals.map((a) => a.at))
    const spread = max - min
    spreads.push(spread)
    lines.push(`  seq ${seq}: ${arrivals.length}/${connected.length} received · spread ${spread}ms`)
  }

  console.log('\nPer-ball fan-out:')
  for (const line of lines) console.log(line)

  const worstSpread = Math.max(...spreads)
  const p95Spread = percentile(spreads, 95)
  const withinSla = worstSpread <= 1000 && missedTotal === 0

  console.log(`\nClients: ${connected.length}`)
  console.log(`Balls observed: ${watchedSeqs.join(', ')}`)
  console.log(`Missed deliveries: ${missedTotal}`)
  console.log(`Fan-out spread: p95 ${p95Spread}ms · max ${worstSpread}ms (target ≤ 1000ms)`)
  console.log(`\n${withinSla ? 'PASS' : 'FAIL'} — every fan receives every ball within one second`)

  for (const client of pool) client.ws.terminate()
  if (!withinSla) process.exit(1)
}

main().catch((err) => {
  console.error('Load test failed:', (err as Error).message)
  process.exit(1)
})
