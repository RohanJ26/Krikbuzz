import crypto from 'node:crypto'
import type Redis from 'ioredis'
import { commentate, summarizeInnings } from './ai.js'
import type { EventBus } from './bus.js'
import { config } from './config.js'
import { computeResult, formatBallLabel, oversText, rollOutcome, type CommentaryInput } from './cricket.js'
import { loadOverBalls, scoreOverQuestions, scoreWinnerQuestion, type ResolvedQuestion } from './crowd.js'
import { advisoryLock, first, query, tx } from './db.js'
import { buildScorecard, getInningsRow, getLeaderboard } from './facts.js'
import { getRedis, logRedisError } from './redis.js'
import { scoreOverPredictions } from './predictions.js'
import { buildProgress } from './progress.js'
import { runRetentionSweep } from './retention.js'
import { buildLive, serializeBall } from './state.js'
import { battingTeamName, bowlingTeamName, teamByName } from './teams.js'
import type { BallRow, MatchRow } from './types.js'

const LOCK_KEY = 'krikbuzz:simulator:leader'
const LOCK_TTL_MS = 4000
const LEADER_REFRESH_MS = 1000
const CONTROL_CHANNEL = 'krikbuzz:simulator:control'

const RELEASE_LOCK_LUA = `
if redis.call('GET', KEYS[1]) == ARGV[1] then
  return redis.call('DEL', KEYS[1])
end
return 0
`

type ScoredBall = {
  matchBefore: MatchRow
  updatedMatch: MatchRow
  ball: BallRow
  overEnded: boolean
  overRuns: number | null
  scoredCount: number
  scoredPredictions: number
  overQuestions: ResolvedQuestion[]
  resolvedQuestions: ResolvedQuestion[]
  inningsEnded: boolean
  endedCycle: number
  endedInnings: number
  result: string | null
}

export type Simulator = {
  start(): void
  stop(): Promise<void>
  step(): Promise<{ queued: boolean }>
  isLeader(): boolean
  getInstanceId(): string
}

export function createSimulator(
  bus: EventBus,
  matchId = config.matchId,
  options: { localStep?: boolean } = {},
): Simulator {
  const redis: Redis | null = getRedis()
  const instanceId = crypto.randomUUID()
  let leader = !redis
  let running = false
  let inFlight = false
  let tickTimer: NodeJS.Timeout | null = null
  let leaderTimer: NodeJS.Timeout | null = null
  let controlSub: Redis | null = null
  let bowlChain: Promise<unknown> = Promise.resolve()

  async function refreshLeadership(): Promise<void> {
    if (!redis) {
      leader = true
      return
    }
    if (redis.status !== 'ready') return
    try {
      const current = await redis.get(LOCK_KEY)
      if (current === instanceId) {
        await redis.pexpire(LOCK_KEY, LOCK_TTL_MS)
        leader = true
        return
      }
      const result = await redis.set(LOCK_KEY, instanceId, 'PX', LOCK_TTL_MS, 'NX')
      leader = result === 'OK'
    } catch {
      // Keep the previous leadership state through transient Redis errors.
    }
  }

  async function setupControlChannel(): Promise<void> {
    if (!redis) return
    try {
      const sub = redis.duplicate({ lazyConnect: true, maxRetriesPerRequest: null })
      sub.on('error', logRedisError('sim-control'))
      await sub.connect()
      await sub.subscribe(CONTROL_CHANNEL)
      sub.on('message', (channel, message) => {
        if (channel !== CONTROL_CHANNEL) return
        if (message === 'step' && leader) {
          enqueueBowl(true).catch((err) => console.error('[sim] control step failed:', (err as Error).message))
        }
      })
      controlSub = sub
    } catch (err) {
      console.error(`[sim] control channel unavailable: ${(err as Error).message}`)
    }
  }

  function enqueueBowl(force: boolean): Promise<boolean> {
    const next = bowlChain.then(
      () => doBowlOnce(force).then((result) => Boolean(result)),
      () => doBowlOnce(force).then((result) => Boolean(result)),
    )
    bowlChain = next.catch(() => false)
    return next
  }

  async function doBowlOnce(force: boolean): Promise<ScoredBall | null> {
    const scored = await tx(async (client) => {
      // Every ball and prediction for a match serializes on this lock, so the
      // prediction "over has started" check cannot race the first delivery.
      await advisoryLock(client, `match:${matchId}`)

      const match = await first<MatchRow>('SELECT * FROM matches WHERE id = $1 FOR UPDATE', [matchId], client)
      if (!match) return null
      if (!match.simulation_enabled && !force) return null

      const batting = teamByName(battingTeamName(match))
      const bowling = teamByName(bowlingTeamName(match))
      const outcome = rollOutcome()
      const striker = match.striker
      const nonStriker = match.non_striker
      const bowler = bowling.bowlers[match.over % bowling.bowlers.length]
      const ballInOver = match.balls_in_over + 1

      let legal = true
      let runsBat = 0
      let extraRuns = 0
      let extraType: string | null = null
      let isWicket = false
      let wicketType: string | null = null
      let nextStriker = striker
      let nextNonStriker = nonStriker
      let nextBatterIndex = match.next_batter_index
      let ballsInOver = match.balls_in_over
      let overDeliveries = match.over_deliveries
      let legalBalls = match.legal_balls
      let runs = match.runs
      let wickets = match.wickets
      let extras = match.extras

      if (outcome.kind === 'wide') {
        legal = false
        extraType = 'wide'
        extraRuns = 1
      } else if (outcome.kind === 'noball') {
        legal = false
        extraType = 'noball'
        extraRuns = 1
        runsBat = outcome.runsBat
        if (runsBat % 2 === 1) [nextStriker, nextNonStriker] = [nextNonStriker, nextStriker]
      } else if (outcome.kind === 'wicket') {
        isWicket = true
        wicketType = outcome.wicketType ?? 'bowled'
      } else {
        runsBat = outcome.runsBat
        if (runsBat % 2 === 1) [nextStriker, nextNonStriker] = [nextNonStriker, nextStriker]
      }

      const totalRuns = runsBat + extraRuns
      const label = formatBallLabel(match.over, ballInOver, extraType)
      runs += totalRuns
      extras += extraRuns

      if (isWicket) {
        wickets += 1
        nextBatterIndex = match.next_batter_index + 1
        nextStriker = batting.batters[nextBatterIndex] ?? ''
      }

      if (legal) {
        legalBalls += 1
        ballsInOver += 1
      }
      overDeliveries += 1

      const snapshot = { runs, wickets, legalBalls }
      const inningsEnded =
        wickets >= match.wickets_per_innings ||
        legalBalls >= match.overs_per_innings * 6 ||
        (match.innings === 2 && match.target != null && runs >= match.target)
      const overEnded = inningsEnded || (legal && ballsInOver >= 6)

      // seq comes from a durable counter so it keeps increasing even after old
      // cycles are pruned from the balls table.
      const seq = match.last_seq + 1

      const ball = await first<BallRow>(
        `INSERT INTO balls (
           match_id, seq, cycle, innings, over, ball_in_over, legal, runs_bat, extras, extra_type,
           total_runs, is_wicket, wicket_type, batter, non_striker, bowler, label,
           score_runs, score_wickets, score_legal_balls, target
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21)
         RETURNING *`,
        [
          matchId,
          seq,
          match.cycle,
          match.innings,
          match.over,
          ballInOver,
          legal,
          runsBat,
          extraRuns,
          extraType,
          totalRuns,
          isWicket,
          wicketType,
          striker,
          nonStriker,
          bowler,
          label,
          snapshot.runs,
          snapshot.wickets,
          snapshot.legalBalls,
          match.target,
        ],
        client,
      )
      if (!ball) throw new Error('Failed to insert ball')

      await client.query(
        `UPDATE innings
         SET runs = $4, wickets = $5, legal_balls = $6, extras = $7, target = $8,
             completed = $9, completed_at = CASE WHEN $9 THEN now() ELSE completed_at END
         WHERE match_id = $1 AND cycle = $2 AND innings = $3`,
        [matchId, match.cycle, match.innings, runs, wickets, legalBalls, extras, match.target, inningsEnded],
      )

      let nextOver = match.over
      let nextBallsInOver = ballsInOver
      let nextOverDeliveries = overDeliveries
      let nextLegalBalls = legalBalls
      let nextRuns = runs
      let nextWickets = wickets
      let nextExtras = extras
      let nextInnings = match.innings
      let nextCycle = match.cycle
      let nextTarget = match.target
      let nextStrikerFinal = nextStriker
      let nextNonStrikerFinal = nextNonStriker
      let nextBatterFinal = nextBatterIndex
      let nextLastResult = match.last_result
      const result =
        match.innings === 2
          ? computeResult(match.team_a, match.team_b, match.target, runs, wickets, match.wickets_per_innings)
          : null

      if (inningsEnded) {
        const resetOver = {
          runs: 0,
          wickets: 0,
          extras: 0,
          legalBalls: 0,
          over: 0,
          ballsInOver: 0,
          overDeliveries: 0,
        }
        if (match.innings === 1) {
          nextInnings = 2
          nextTarget = runs + 1
        } else {
          nextInnings = 1
          nextCycle = match.cycle + 1
          nextTarget = null
          if (result) nextLastResult = result
        }
        nextRuns = resetOver.runs
        nextWickets = resetOver.wickets
        nextExtras = resetOver.extras
        nextLegalBalls = resetOver.legalBalls
        nextOver = resetOver.over
        nextBallsInOver = resetOver.ballsInOver
        nextOverDeliveries = resetOver.overDeliveries
        const nextBatting = teamByName(nextInnings === 1 ? match.team_a : match.team_b)
        const nextBowling = teamByName(nextInnings === 1 ? match.team_b : match.team_a)
        nextStrikerFinal = nextBatting.batters[0]
        nextNonStrikerFinal = nextBatting.batters[1]
        nextBatterFinal = 2

        await client.query(
          `INSERT INTO innings (match_id, cycle, innings, batting_team, bowling_team, target)
           VALUES ($1, $2, $3, $4, $5, $6)
           ON CONFLICT (match_id, cycle, innings) DO NOTHING`,
          [matchId, nextCycle, nextInnings, nextBatting.name, nextBowling.name, nextTarget],
        )
      } else if (overEnded) {
        nextOver = match.over + 1
        nextBallsInOver = 0
        nextOverDeliveries = 0
        ;[nextStrikerFinal, nextNonStrikerFinal] = [nextNonStriker, nextStriker]
      }

      await client.query(
        `UPDATE matches
         SET cycle = $2, innings = $3, over = $4, balls_in_over = $5, over_deliveries = $6,
             legal_balls = $7, runs = $8, wickets = $9, extras = $10, target = $11, last_result = $12,
             striker = $13, non_striker = $14, next_batter_index = $15, last_seq = $16, updated_at = now()
         WHERE id = $1`,
        [
          matchId,
          nextCycle,
          nextInnings,
          nextOver,
          nextBallsInOver,
          nextOverDeliveries,
          nextLegalBalls,
          nextRuns,
          nextWickets,
          nextExtras,
          nextTarget,
          nextLastResult,
          nextStrikerFinal,
          nextNonStrikerFinal,
          nextBatterFinal,
          seq,
        ],
      )

      let overRuns: number | null = null
      let scoredCount = 0
      let scoredPredictions = 0
      let overQuestions: ResolvedQuestion[] = []
      let winnerQuestions: ResolvedQuestion[] = []
      if (overEnded) {
        const overBalls = await loadOverBalls(matchId, match.cycle, match.innings, match.over, client)
        overRuns = overBalls.reduce((sum, item) => sum + item.total_runs, 0)
        const predictions = await scoreOverPredictions(
          matchId,
          match.cycle,
          match.innings,
          match.over,
          overRuns,
          client,
        )
        scoredPredictions = predictions.scoredCalls
        overQuestions = await scoreOverQuestions(
          match,
          match.cycle,
          match.innings,
          match.over,
          overBalls,
          overRuns,
          client,
        )
        scoredCount = overQuestions.reduce((sum, item) => sum + item.scoredCalls, 0) + scoredPredictions
      }

      if (inningsEnded && nextCycle > match.cycle) {
        winnerQuestions = await scoreWinnerQuestion(match, match.cycle, result, client)
        // Keep full detail for recent archived games, roll older crowd calls
        // into fan_scores and drop expired rows so storage stays bounded.
        await runRetentionSweep(matchId, nextCycle, client)
      }

      const updatedMatch = await first<MatchRow>('SELECT * FROM matches WHERE id = $1', [matchId], client)
      if (!updatedMatch) throw new Error('Failed to reload match')

      return {
        matchBefore: match,
        updatedMatch,
        ball,
        overEnded,
        overRuns,
        scoredCount,
        scoredPredictions,
        overQuestions,
        resolvedQuestions: [...overQuestions, ...winnerQuestions],
        inningsEnded,
        endedCycle: match.cycle,
        endedInnings: match.innings,
        result,
      } satisfies ScoredBall
    })

    if (!scored) return null
    await emitBallEvents(scored)
    return scored
  }

  async function emitBallEvents(scored: ScoredBall): Promise<void> {
    const { ball, matchBefore, updatedMatch } = scored
    const live = buildLive(updatedMatch)
    const [scorecard, progress] = await Promise.all([
      buildScorecard(updatedMatch.id, updatedMatch.cycle, updatedMatch.innings, {
        live: updatedMatch,
      }),
      buildProgress(updatedMatch).catch((err) => {
        console.error('[sim] progress event failed:', (err as Error).message)
        return null
      }),
    ])

    await bus.publish({
      ...serializeBall(ball),
      emittedAt: new Date().toISOString(),
      live,
      scorecard,
      progress,
    })

    for (const question of scored.resolvedQuestions) {
      await bus.publish({
        type: 'crowd_update',
        matchId,
        questionId: question.id,
        scoredCalls: question.scoredCalls,
      })
    }

    if (scored.overEnded) {
      const settled = scored.overQuestions[0] ?? null
      await bus.publish({
        type: 'over_end',
        matchId,
        seq: ball.seq,
        cycle: scored.endedCycle,
        innings: scored.endedInnings,
        over: ball.over,
        label: `Over ${ball.over + 1}`,
        runs: scored.overRuns,
        question: settled?.question ?? null,
        correctOption: settled?.correctOption ?? null,
        resultLabel: settled?.resultLabel ?? null,
        scoredCount: scored.scoredCount,
        scoredPredictions: scored.scoredPredictions,
        inningsEnded: scored.inningsEnded,
      })
      try {
        await bus.publish({
          type: 'leaderboard',
          matchId,
          leaderboard: await getLeaderboard(matchId),
        })
      } catch (err) {
        console.error('[sim] leaderboard event failed:', (err as Error).message)
      }
    }

    if (scored.inningsEnded) {
      try {
        const inningsRow = await getInningsRow(matchId, scored.endedCycle, scored.endedInnings)
        const endedScorecard = await buildScorecard(matchId, scored.endedCycle, scored.endedInnings)
        await bus.publish({
          type: 'innings_end',
          matchId,
          cycle: scored.endedCycle,
          innings: scored.endedInnings,
          battingTeam: inningsRow?.batting_team ?? battingTeamName(matchBefore),
          bowlingTeam: inningsRow?.bowling_team ?? bowlingTeamName(matchBefore),
          score: {
            runs: inningsRow?.runs ?? ball.score_runs,
            wickets: inningsRow?.wickets ?? ball.score_wickets,
            legalBalls: inningsRow?.legal_balls ?? ball.score_legal_balls,
            overs: oversText(inningsRow?.legal_balls ?? ball.score_legal_balls),
            extras: inningsRow?.extras ?? 0,
            target: inningsRow?.target ?? ball.target,
          },
          result: scored.result,
          scorecard: endedScorecard,
        })
      } catch (err) {
        console.error('[sim] innings_end event failed:', (err as Error).message)
      }
      void publishInningsSummary(scored.endedCycle, scored.endedInnings).catch((err) => {
        console.error('[sim] innings summary failed:', (err as Error).message)
      })
    }

    const commentaryInput: CommentaryInput = {
      seq: ball.seq,
      label: ball.label,
      over: ball.over,
      legal: ball.legal,
      extraType: ball.extra_type,
      runsBat: ball.runs_bat,
      totalRuns: ball.total_runs,
      isWicket: ball.is_wicket,
      wicketType: ball.wicket_type,
      batter: ball.batter,
      bowler: ball.bowler,
      score: {
        runs: ball.score_runs,
        wickets: ball.score_wickets,
        legalBalls: ball.score_legal_balls,
        overs: oversText(ball.score_legal_balls),
        target: ball.target,
      },
    }
    const ctx = {
      matchTitle: matchBefore.title,
      battingTeam: battingTeamName(matchBefore),
      bowlingTeam: bowlingTeamName(matchBefore),
    }
    void (async () => {
      const result = await commentate(commentaryInput, ctx)
      const updated = await query(
        `UPDATE balls SET commentary = $3 WHERE match_id = $1 AND seq = $2 AND commentary IS NULL RETURNING seq`,
        [matchId, ball.seq, result.text],
      )
      if (updated.length > 0) {
        await bus.publish({
          type: 'commentary',
          matchId,
          seq: ball.seq,
          text: result.text,
          engine: result.engine,
        })
      }
    })().catch((err) => console.error('[sim] commentary failed:', (err as Error).message))
  }

  async function publishInningsSummary(cycle: number, innings: number): Promise<void> {
    const summary = await summarizeInnings(matchId, cycle, innings)
    if (!summary) return
    await query(
      `UPDATE innings SET summary = $4, highlights = $5::jsonb WHERE match_id = $1 AND cycle = $2 AND innings = $3`,
      [matchId, cycle, innings, summary.summary, JSON.stringify(summary.highlights)],
    )
    await bus.publish({
      type: 'innings_summary',
      matchId,
      cycle,
      innings,
      summary: summary.summary,
      highlights: summary.highlights,
      engine: summary.engine,
    })
  }

  async function runTick(): Promise<void> {
    if (!running) return
    const startedAt = Date.now()
    if (leader && !inFlight) {
      inFlight = true
      try {
        await enqueueBowl(false)
      } catch (err) {
        console.error('[sim] ball tick failed:', (err as Error).message)
      } finally {
        inFlight = false
      }
    }
    if (!running) return
    const delay = Math.max(0, config.ballIntervalMs - (Date.now() - startedAt))
    tickTimer = setTimeout(() => {
      void runTick()
    }, delay)
    tickTimer.unref?.()
  }

  function start(): void {
    if (running) return
    running = true
    void refreshLeadership()
    leaderTimer = setInterval(() => {
      void refreshLeadership()
    }, LEADER_REFRESH_MS)
    leaderTimer.unref?.()
    void setupControlChannel()
    tickTimer = setTimeout(() => {
      void runTick()
    }, config.ballIntervalMs)
    tickTimer.unref?.()
  }

  async function stop(): Promise<void> {
    running = false
    if (tickTimer) clearTimeout(tickTimer)
    if (leaderTimer) clearInterval(leaderTimer)
    tickTimer = null
    leaderTimer = null
    if (controlSub) {
      try {
        await controlSub.quit()
      } catch {
        controlSub.disconnect()
      }
      controlSub = null
    }
    if (redis && leader) {
      try {
        await redis.eval(RELEASE_LOCK_LUA, 1, LOCK_KEY, instanceId)
      } catch {
        // Lock will expire on its own.
      }
    }
  }

  async function step(): Promise<{ queued: boolean }> {
    if (!redis || options.localStep) {
      const bowled = await enqueueBowl(true)
      return { queued: bowled }
    }
    if (leader) {
      const bowled = await enqueueBowl(true)
      return { queued: bowled }
    }
    await redis.publish(CONTROL_CHANNEL, 'step')
    return { queued: true }
  }

  return {
    start,
    stop,
    step,
    isLeader: () => leader,
    getInstanceId: () => instanceId,
  }
}
