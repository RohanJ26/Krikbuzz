import { first, query, type DbClient } from './db.js'
import { oversText } from './cricket.js'
import { battingTeamName, bowlingTeamName, teamByName, teamShort } from './teams.js'
import type {
  BallRow,
  BattingLine,
  BowlingLine,
  ChatRow,
  InningsRow,
  MatchRow,
  Scorecard,
} from './types.js'

export function round2(value: number): number {
  return Math.round(value * 100) / 100
}

export function toIso(value: Date | string | null | undefined): string | null {
  if (!value) return null
  const date = value instanceof Date ? value : new Date(value)
  return Number.isNaN(date.getTime()) ? String(value) : date.toISOString()
}

export async function getMatchRow(matchId: string, client?: DbClient): Promise<MatchRow | null> {
  return first<MatchRow>('SELECT * FROM matches WHERE id = $1', [matchId], client)
}

export async function listMatchRows(): Promise<MatchRow[]> {
  return query<MatchRow>('SELECT * FROM matches ORDER BY id')
}

export function publicMatch(m: MatchRow) {
  return {
    id: m.id,
    title: m.title,
    venue: m.venue,
    teamA: m.team_a,
    teamB: m.team_b,
    teamAShort: teamShort(m.team_a),
    teamBShort: teamShort(m.team_b),
    oversPerInnings: m.overs_per_innings,
    wicketsPerInnings: m.wickets_per_innings,
    cycle: m.cycle,
    innings: m.innings,
    status: m.status,
    simulationEnabled: m.simulation_enabled,
    battingTeam: battingTeamName(m),
    bowlingTeam: bowlingTeamName(m),
    lastResult: m.last_result ?? null,
  }
}

export function currentBowler(m: MatchRow): string {
  const bowling = teamByName(bowlingTeamName(m))
  return bowling.bowlers[m.over % bowling.bowlers.length]
}

export async function getInningsRow(
  matchId: string,
  cycle: number,
  innings: number,
  client?: DbClient,
): Promise<InningsRow | null> {
  return first<InningsRow>(
    'SELECT * FROM innings WHERE match_id = $1 AND cycle = $2 AND innings = $3',
    [matchId, cycle, innings],
    client,
  )
}

export async function buildScorecard(
  matchId: string,
  cycle: number,
  innings: number,
  opts: { live?: MatchRow } = {},
): Promise<Scorecard> {
  const [batRows, bowlRows] = await Promise.all([
    query<{
      name: string
      runs: number
      balls: number
      fours: number
      sixes: number
      dismissal: string | null
    }>(
      `SELECT b.batter AS name,
              COALESCE(SUM(b.runs_bat), 0)::int AS runs,
              COUNT(*) FILTER (WHERE b.legal OR b.extra_type = 'noball')::int AS balls,
              COUNT(*) FILTER (WHERE b.runs_bat = 4)::int AS fours,
              COUNT(*) FILTER (WHERE b.runs_bat = 6)::int AS sixes,
              MAX(b.wicket_type) FILTER (WHERE b.is_wicket) AS dismissal
       FROM balls b
       WHERE b.match_id = $1 AND b.cycle = $2 AND b.innings = $3
       GROUP BY b.batter
       ORDER BY MIN(b.id) ASC`,
      [matchId, cycle, innings],
    ),
    query<{
      name: string
      balls: number
      runs: number
      wickets: number
      wides: number
      no_balls: number
    }>(
      `SELECT b.bowler AS name,
              COUNT(*) FILTER (WHERE b.legal)::int AS balls,
              COALESCE(SUM(b.total_runs), 0)::int AS runs,
              COUNT(*) FILTER (WHERE b.is_wicket AND b.wicket_type <> 'run out')::int AS wickets,
              COUNT(*) FILTER (WHERE b.extra_type = 'wide')::int AS wides,
              COUNT(*) FILTER (WHERE b.extra_type = 'noball')::int AS no_balls
       FROM balls b
       WHERE b.match_id = $1 AND b.cycle = $2 AND b.innings = $3
       GROUP BY b.bowler
       ORDER BY MIN(b.id) ASC`,
      [matchId, cycle, innings],
    ),
  ])

  const batting: BattingLine[] = batRows.map((row) => ({
    name: row.name,
    runs: row.runs,
    balls: row.balls,
    fours: row.fours,
    sixes: row.sixes,
    strikeRate: row.balls > 0 ? round2((row.runs / row.balls) * 100) : 0,
    out: Boolean(row.dismissal),
    dismissal: row.dismissal,
  }))

  if (opts.live && opts.live.cycle === cycle && opts.live.innings === innings) {
    for (const name of [opts.live.striker, opts.live.non_striker]) {
      if (name && !batting.some((line) => line.name === name)) {
        batting.push({ name, runs: 0, balls: 0, fours: 0, sixes: 0, strikeRate: 0, out: false, dismissal: null })
      }
    }
  }

  const bowling: BowlingLine[] = bowlRows.map((row) => ({
    name: row.name,
    overs: oversText(row.balls),
    balls: row.balls,
    runs: row.runs,
    wickets: row.wickets,
    economy: row.balls > 0 ? round2((row.runs / row.balls) * 6) : 0,
    wides: row.wides,
    noBalls: row.no_balls,
  }))

  if (opts.live && opts.live.cycle === cycle && opts.live.innings === innings) {
    const bowler = currentBowler(opts.live)
    if (!bowling.some((line) => line.name === bowler)) {
      bowling.push({ name: bowler, overs: '0.0', balls: 0, runs: 0, wickets: 0, economy: 0, wides: 0, noBalls: 0 })
    }
  }

  return { batting, bowling }
}

export type ScorerLine = {
  name: string
  team: string
  runs: number
  balls: number
  fours: number
  sixes: number
  strikeRate: number
}

export async function getTopScorers(matchId: string, cycle: number, limit = 5): Promise<ScorerLine[]> {
  const m = await getMatchRow(matchId)
  if (!m) return []
  const rows = await query<{
    name: string
    team: string
    runs: number
    balls: number
    fours: number
    sixes: number
  }>(
    `SELECT b.batter AS name,
            (CASE WHEN b.innings = 1 THEN $2 ELSE $3 END) AS team,
            COALESCE(SUM(b.runs_bat), 0)::int AS runs,
            COUNT(*) FILTER (WHERE b.legal OR b.extra_type = 'noball')::int AS balls,
            COUNT(*) FILTER (WHERE b.runs_bat = 4)::int AS fours,
            COUNT(*) FILTER (WHERE b.runs_bat = 6)::int AS sixes
     FROM balls b
     WHERE b.match_id = $1 AND b.cycle = $4
     GROUP BY b.batter, (CASE WHEN b.innings = 1 THEN $2 ELSE $3 END)
     ORDER BY runs DESC, balls ASC, name ASC
     LIMIT $5`,
    [matchId, m.team_a, m.team_b, cycle, limit],
  )
  return rows.map((row) => ({
    ...row,
    strikeRate: row.balls > 0 ? round2((row.runs / row.balls) * 100) : 0,
  }))
}

export type BowlerLine = {
  name: string
  team: string
  wickets: number
  balls: number
  overs: string
  runs: number
  economy: number
}

export async function getTopBowlers(matchId: string, cycle: number, limit = 5): Promise<BowlerLine[]> {
  const m = await getMatchRow(matchId)
  if (!m) return []
  const rows = await query<{ name: string; team: string; wickets: number; balls: number; runs: number }>(
    `SELECT b.bowler AS name,
            (CASE WHEN b.innings = 1 THEN $3 ELSE $2 END) AS team,
            COUNT(*) FILTER (WHERE b.is_wicket AND b.wicket_type <> 'run out')::int AS wickets,
            COUNT(*) FILTER (WHERE b.legal)::int AS balls,
            COALESCE(SUM(b.total_runs), 0)::int AS runs
     FROM balls b
     WHERE b.match_id = $1 AND b.cycle = $4
     GROUP BY b.bowler, (CASE WHEN b.innings = 1 THEN $3 ELSE $2 END)
     ORDER BY wickets DESC, runs ASC, name ASC
     LIMIT $5`,
    [matchId, m.team_a, m.team_b, cycle, limit],
  )
  return rows.map((row) => ({
    ...row,
    overs: oversText(row.balls),
    economy: row.balls > 0 ? round2((row.runs / row.balls) * 6) : 0,
  }))
}

export async function getBoundaryLeaders(matchId: string, cycle: number, kind: 'fours' | 'sixes', limit = 5) {
  const m = await getMatchRow(matchId)
  if (!m) return []
  const target = kind === 'fours' ? 4 : 6
  const rows = await query<{ name: string; team: string; count: number }>(
    `SELECT b.batter AS name,
            (CASE WHEN MAX(b.innings) = 1 THEN $2 ELSE $3 END) AS team,
            COUNT(*)::int AS count
     FROM balls b
     WHERE b.match_id = $1 AND b.cycle = $4 AND b.runs_bat = $5
     GROUP BY b.batter
     ORDER BY count DESC, name ASC
     LIMIT $6`,
    [matchId, m.team_a, m.team_b, cycle, target, limit],
  )
  return rows
}

export async function getPlayerStats(matchId: string, cycle: number, nameQuery: string) {
  const m = await getMatchRow(matchId)
  if (!m) return null
  const term = nameQuery.trim()
  if (!term) return null
  const batting = await first<{
    name: string
    team: string
    runs: number
    balls: number
    fours: number
    sixes: number
    outs: number
    dismissal: string | null
  }>(
    `SELECT b.batter AS name,
            (CASE WHEN MAX(b.innings) = 1 THEN $2 ELSE $3 END) AS team,
            COALESCE(SUM(b.runs_bat), 0)::int AS runs,
            COUNT(*) FILTER (WHERE b.legal OR b.extra_type = 'noball')::int AS balls,
            COUNT(*) FILTER (WHERE b.runs_bat = 4)::int AS fours,
            COUNT(*) FILTER (WHERE b.runs_bat = 6)::int AS sixes,
            COUNT(*) FILTER (WHERE b.is_wicket)::int AS outs,
            MAX(b.wicket_type) FILTER (WHERE b.is_wicket) AS dismissal
     FROM balls b
     WHERE b.match_id = $1 AND b.cycle = $4
       AND (LOWER(b.batter) = LOWER($5) OR b.batter ILIKE '%' || $5 || '%')
     GROUP BY b.batter
     ORDER BY LENGTH(b.batter) ASC
     LIMIT 1`,
    [matchId, m.team_a, m.team_b, cycle, term],
  )
  const bowling = await first<{
    name: string
    team: string
    wickets: number
    balls: number
    runs: number
    wides: number
    no_balls: number
  }>(
    `SELECT b.bowler AS name,
            (CASE WHEN MAX(b.innings) = 1 THEN $3 ELSE $2 END) AS team,
            COUNT(*) FILTER (WHERE b.is_wicket AND b.wicket_type <> 'run out')::int AS wickets,
            COUNT(*) FILTER (WHERE b.legal)::int AS balls,
            COALESCE(SUM(b.total_runs), 0)::int AS runs,
            COUNT(*) FILTER (WHERE b.extra_type = 'wide')::int AS wides,
            COUNT(*) FILTER (WHERE b.extra_type = 'noball')::int AS no_balls
     FROM balls b
     WHERE b.match_id = $1 AND b.cycle = $4
       AND (LOWER(b.bowler) = LOWER($5) OR b.bowler ILIKE '%' || $5 || '%')
     GROUP BY b.bowler
     ORDER BY LENGTH(b.bowler) ASC
     LIMIT 1`,
    [matchId, m.team_a, m.team_b, cycle, term],
  )
  if (!batting && !bowling) return null
  return {
    name: batting?.name ?? bowling!.name,
    team: batting?.team ?? bowling!.team,
    batting: batting
      ? {
          runs: batting.runs,
          balls: batting.balls,
          fours: batting.fours,
          sixes: batting.sixes,
          strikeRate: batting.balls > 0 ? round2((batting.runs / batting.balls) * 100) : 0,
          outs: batting.outs,
          dismissal: batting.dismissal,
        }
      : null,
    bowling: bowling
      ? {
          wickets: bowling.wickets,
          balls: bowling.balls,
          overs: oversText(bowling.balls),
          runs: bowling.runs,
          economy: bowling.balls > 0 ? round2((bowling.runs / bowling.balls) * 6) : 0,
          wides: bowling.wides,
          noBalls: bowling.no_balls,
        }
      : null,
  }
}

export async function getRecentBalls(matchId: string, limit = 12): Promise<BallRow[]> {
  const safeLimit = Math.min(Math.max(1, limit), 60)
  return query<BallRow>(
    `SELECT * FROM (
       SELECT * FROM balls WHERE match_id = $1 ORDER BY seq DESC LIMIT $2
     ) recent ORDER BY seq ASC`,
    [matchId, safeLimit],
  )
}

export async function getCycleBalls(matchId: string, cycle: number): Promise<BallRow[]> {
  return query<BallRow>(
    'SELECT * FROM balls WHERE match_id = $1 AND cycle = $2 ORDER BY seq ASC',
    [matchId, cycle],
  )
}

export async function getBallsSince(matchId: string, since: number, limit = 500): Promise<BallRow[]> {
  const safeLimit = Math.min(Math.max(1, limit), 2000)
  return query<BallRow>(
    `SELECT * FROM balls WHERE match_id = $1 AND seq > $2 ORDER BY seq ASC LIMIT $3`,
    [matchId, since, safeLimit],
  )
}

export async function getOverFacts(matchId: string, cycle: number, innings: number, over: number) {
  const summary = await first<{ runs: number; balls: number; legal_balls: number }>(
    `SELECT COALESCE(SUM(total_runs), 0)::int AS runs,
            COUNT(*)::int AS balls,
            COUNT(*) FILTER (WHERE legal)::int AS legal_balls
     FROM balls
     WHERE match_id = $1 AND cycle = $2 AND innings = $3 AND over = $4`,
    [matchId, cycle, innings, over],
  )
  const deliveries = await query<BallRow>(
    'SELECT * FROM balls WHERE match_id = $1 AND cycle = $2 AND innings = $3 AND over = $4 ORDER BY seq ASC',
    [matchId, cycle, innings, over],
  )
  return {
    over,
    runs: summary?.runs ?? 0,
    balls: summary?.balls ?? 0,
    legal_balls: summary?.legal_balls ?? 0,
    deliveries,
  }
}

export async function getFallOfWickets(matchId: string, cycle: number, innings: number) {
  return query<{
    seq: number
    label: string
    batter: string
    bowler: string
    wicket_type: string
    score: number
    wickets: number
  }>(
    `SELECT seq, label, batter, bowler, wicket_type, score_runs AS score, score_wickets AS wickets
     FROM balls
     WHERE match_id = $1 AND cycle = $2 AND innings = $3 AND is_wicket = true
     ORDER BY seq ASC`,
    [matchId, cycle, innings],
  )
}

export async function getPartnership(matchId: string, cycle: number, innings: number) {
  const lastWicket = await first<{ last_seq: number }>(
    `SELECT COALESCE(MAX(seq), 0)::int AS last_seq
     FROM balls
     WHERE match_id = $1 AND cycle = $2 AND innings = $3 AND is_wicket = true`,
    [matchId, cycle, innings],
  )
  const runs = await first<{ runs: number; balls: number; legal_balls: number }>(
    `SELECT COALESCE(SUM(total_runs), 0)::int AS runs,
            COUNT(*)::int AS balls,
            COUNT(*) FILTER (WHERE legal)::int AS legal_balls
     FROM balls
     WHERE match_id = $1 AND cycle = $2 AND innings = $3 AND seq > $4`,
    [matchId, cycle, innings, lastWicket?.last_seq ?? 0],
  )
  const m = await getMatchRow(matchId)
  const isLive = m && m.cycle === cycle && m.innings === innings
  return {
    runs: runs?.runs ?? 0,
    balls: runs?.balls ?? 0,
    legalBalls: runs?.legal_balls ?? 0,
    batters: isLive ? [m.striker, m.non_striker].filter(Boolean) : [],
  }
}

export type LeaderboardEntry = {
  rank: number
  userId: string
  name: string
  points: number
  callsScored: number
  exactHits: number
  closeHits: number
  isAdmin?: boolean
}

/**
 * All-time crowd-call standings: lifetime totals folded into fan_scores plus
 * every scored call still in the live retention window, ordered by points and
 * then correct calls (earliest call breaks the remaining ties).
 */
export async function getLeaderboard(matchId: string, limit = 50): Promise<LeaderboardEntry[]> {
  const rows = await query<{
    id: string
    name: string
    role: string
    points: number
    calls_scored: number
    exact_hits: number
    close_hits: number
  }>(
    `WITH rolled AS (
       SELECT user_id, points, calls_scored, exact_hits, close_hits, first_call
       FROM fan_scores
       WHERE match_id = $1
     ),
     live AS (
       SELECT c.user_id,
              COALESCE(SUM(c.points), 0)::int AS points,
              COUNT(c.question_id) FILTER (WHERE c.scored_at IS NOT NULL)::int AS calls_scored,
              COUNT(c.question_id) FILTER (WHERE c.points = 10)::int AS exact_hits,
              COUNT(c.question_id) FILTER (WHERE c.points = 3)::int AS close_hits,
              MIN(c.created_at) AS first_call
       FROM crowd_calls c
       WHERE c.match_id = $1
       GROUP BY c.user_id
     ),
     predicted AS (
       SELECT p.user_id,
              COALESCE(SUM(p.points), 0)::int AS points,
              COUNT(*) FILTER (WHERE p.scored_at IS NOT NULL)::int AS calls_scored,
              COUNT(*) FILTER (WHERE p.points = 10)::int AS exact_hits,
              COUNT(*) FILTER (WHERE p.points = 3)::int AS close_hits,
              MIN(p.created_at) AS first_call
       FROM predictions p
       WHERE p.match_id = $1
       GROUP BY p.user_id
     ),
     combined AS (
       SELECT user_id,
              SUM(points)::int AS points,
              SUM(calls_scored)::int AS calls_scored,
              SUM(exact_hits)::int AS exact_hits,
              SUM(close_hits)::int AS close_hits,
              MIN(first_call) AS first_call
       FROM (SELECT * FROM rolled UNION ALL SELECT * FROM live UNION ALL SELECT * FROM predicted) sources
       GROUP BY user_id
     )
     SELECT u.id, u.name, u.role, c.points, c.calls_scored, c.exact_hits, c.close_hits
     FROM combined c
     JOIN users u ON u.id = c.user_id
     ORDER BY c.points DESC, c.exact_hits DESC, c.first_call ASC NULLS LAST, u.name ASC
     LIMIT $2`,
    [matchId, limit],
  )
  return rows.map((row, index) => ({
    rank: index + 1,
    userId: row.id,
    name: row.name,
    points: row.points,
    callsScored: row.calls_scored,
    exactHits: row.exact_hits,
    closeHits: row.close_hits,
  }))
}

export async function getRecentChat(matchId: string, limit = 50) {
  const rows = await query<ChatRow>(
    `SELECT * FROM (
       SELECT * FROM chat_messages WHERE match_id = $1 ORDER BY id DESC LIMIT $2
     ) recent ORDER BY id ASC`,
    [matchId, limit],
  )
  return rows.map((row) => ({
    id: row.id,
    userId: row.user_id,
    userName: row.user_name,
    text: row.text,
    createdAt: toIso(row.created_at),
  }))
}

export function publicInnings(row: InningsRow) {
  return {
    id: row.id,
    cycle: row.cycle,
    innings: row.innings,
    battingTeam: row.batting_team,
    bowlingTeam: row.bowling_team,
    runs: row.runs,
    wickets: row.wickets,
    legalBalls: row.legal_balls,
    overs: oversText(row.legal_balls),
    extras: row.extras,
    target: row.target,
    completed: row.completed,
    summary: row.summary,
    highlights: row.highlights ?? [],
  }
}
