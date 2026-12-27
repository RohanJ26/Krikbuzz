import { computeUpcomingOver, oversText, requiredRate, runRate } from './cricket.js'
import {
  buildScorecard,
  currentBowler,
  getLeaderboard,
  getMatchRow,
  getRecentBalls,
  publicMatch,
  round2,
  toIso,
} from './facts.js'
import { buildProgress } from './progress.js'
import { battingTeamName, bowlingTeamName } from './teams.js'
import type { BallRow, MatchRow } from './types.js'

export function buildLive(m: MatchRow) {
  const rr = requiredRate(m.runs, m.legal_balls, m.target, m.overs_per_innings)
  return {
    matchId: m.id,
    cycle: m.cycle,
    innings: m.innings,
    over: m.over,
    ballsInOver: m.balls_in_over,
    overDeliveries: m.over_deliveries,
    legalBalls: m.legal_balls,
    runs: m.runs,
    wickets: m.wickets,
    extras: m.extras,
    overs: oversText(m.legal_balls),
    runRate: round2(runRate(m.runs, m.legal_balls)),
    target: m.target,
    requiredRate: rr == null ? null : round2(rr),
    striker: m.striker,
    nonStriker: m.non_striker,
    bowler: currentBowler(m),
    battingTeam: battingTeamName(m),
    bowlingTeam: bowlingTeamName(m),
    upcomingOver: computeUpcomingOver(m),
    simulationEnabled: m.simulation_enabled,
    lastResult: m.last_result ?? null,
  }
}

export type LiveInfo = ReturnType<typeof buildLive>

export function serializeBall(row: BallRow) {
  return {
    type: 'ball' as const,
    matchId: row.match_id,
    seq: row.seq,
    cycle: row.cycle,
    innings: row.innings,
    over: row.over,
    ballInOver: row.ball_in_over,
    legal: row.legal,
    runsBat: row.runs_bat,
    extras: row.extras,
    extraType: row.extra_type,
    totalRuns: row.total_runs,
    runs: row.total_runs,
    isWicket: row.is_wicket,
    wicketType: row.wicket_type,
    batter: row.batter,
    nonStriker: row.non_striker,
    bowler: row.bowler,
    label: row.label,
    score: {
      runs: row.score_runs,
      wickets: row.score_wickets,
      legalBalls: row.score_legal_balls,
      overs: oversText(row.score_legal_balls),
      target: row.target,
    },
    commentary: row.commentary ?? null,
    createdAt: toIso(row.created_at),
  }
}

export type BallEvent = ReturnType<typeof serializeBall>

export async function buildState(matchId: string) {
  const m = await getMatchRow(matchId)
  if (!m) return null
  const [scorecard, recent, leaderboard, progress] = await Promise.all([
    buildScorecard(m.id, m.cycle, m.innings, { live: m }),
    getRecentBalls(m.id, 12),
    getLeaderboard(m.id),
    buildProgress(m),
  ])
  const live = buildLive(m)
  return {
    type: 'state' as const,
    serverTime: new Date().toISOString(),
    match: publicMatch(m),
    live,
    upcomingOver: live.upcomingOver,
    scorecard,
    recentBalls: recent.map(serializeBall),
    leaderboard,
    progress,
  }
}

export type MatchState = NonNullable<Awaited<ReturnType<typeof buildState>>>

export async function buildLeaderboardEvent(matchId: string) {
  return { type: 'leaderboard' as const, matchId, leaderboard: await getLeaderboard(matchId) }
}
