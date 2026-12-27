import { query } from './db.js'
import { battingTeamName, bowlingTeamName, teamShort } from './teams.js'
import type { MatchRow } from './types.js'

export const FORECAST_SAMPLES = 2000
const MAX_CACHE_ENTRIES = 64

type RunBucket = { runs: number; weight: number }

type OutcomeDist = {
  total: number
  wicket: number
  wide: number
  noball: number
  wideRuns: number
  noballRuns: number
  runs: RunBucket[]
}

export type Forecast = {
  matchId: string
  cycle: number
  innings: number
  teamA: string
  teamB: string
  teamAShort: string
  teamBShort: string
  battingTeam: string
  battingShort: string
  bowlingTeam: string
  bowlingShort: string
  winProbability: { teamA: number; teamB: number }
  favourite: 'teamA' | 'teamB' | 'even'
  projected: {
    runs: number
    low: number
    high: number
    ballsLeft: number
    wicketsLeft: number
    target: number | null
  }
  headline: string
  samples: number
  ballsObserved: number
  updatedAt: string
}

type DistRow = {
  total: number
  wickets: number
  wides: number
  noballs: number
  dots: number
  ones: number
  twos: number
  threes: number
  fours: number
  sixes: number
  wide_runs: number
  noball_runs: number
}

// Same shape as the live simulator's outcome tables, used before enough balls
// have been stored to model from real data.
const FALLBACK_DIST: OutcomeDist = {
  total: 1000,
  wicket: 58,
  wide: 32,
  noball: 12,
  wideRuns: 1,
  noballRuns: 2.5,
  runs: [
    { runs: 0, weight: 294 },
    { runs: 1, weight: 275 },
    { runs: 2, weight: 111 },
    { runs: 3, weight: 14 },
    { runs: 4, weight: 130 },
    { runs: 6, weight: 72 },
  ],
}

const cache = new Map<string, Forecast>()

function hashString(value: string): number {
  let hash = 2166136261
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return hash >>> 0
}

function mulberry32(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function toDist(row: DistRow | null): { dist: OutcomeDist; ballsObserved: number } {
  if (!row || row.total < 24) return { dist: FALLBACK_DIST, ballsObserved: row?.total ?? 0 }
  const runs: RunBucket[] = [
    { runs: 0, weight: row.dots },
    { runs: 1, weight: row.ones },
    { runs: 2, weight: row.twos },
    { runs: 3, weight: row.threes },
    { runs: 4, weight: row.fours },
    { runs: 6, weight: row.sixes },
  ].filter((bucket) => bucket.weight > 0)
  const legalRuns = runs.reduce((sum, bucket) => sum + bucket.weight, 0)
  if (legalRuns === 0) return { dist: FALLBACK_DIST, ballsObserved: row.total }
  return {
    dist: {
      total: row.total,
      wicket: row.wickets,
      wide: row.wides,
      noball: row.noballs,
      wideRuns: row.wide_runs > 0 ? row.wide_runs : 1,
      noballRuns: row.noball_runs > 0 ? row.noball_runs : 1,
      runs,
    },
    ballsObserved: row.total,
  }
}

async function loadDistribution(matchId: string): Promise<{ dist: OutcomeDist; ballsObserved: number }> {
  const row = await query<DistRow>(
    `SELECT COUNT(*)::int AS total,
            COUNT(*) FILTER (WHERE extra_type IS NULL AND is_wicket)::int AS wickets,
            COUNT(*) FILTER (WHERE extra_type = 'wide')::int AS wides,
            COUNT(*) FILTER (WHERE extra_type = 'noball')::int AS noballs,
            COUNT(*) FILTER (WHERE extra_type IS NULL AND NOT is_wicket AND runs_bat = 0)::int AS dots,
            COUNT(*) FILTER (WHERE extra_type IS NULL AND NOT is_wicket AND runs_bat = 1)::int AS ones,
            COUNT(*) FILTER (WHERE extra_type IS NULL AND NOT is_wicket AND runs_bat = 2)::int AS twos,
            COUNT(*) FILTER (WHERE extra_type IS NULL AND NOT is_wicket AND runs_bat = 3)::int AS threes,
            COUNT(*) FILTER (WHERE extra_type IS NULL AND NOT is_wicket AND runs_bat = 4)::int AS fours,
            COUNT(*) FILTER (WHERE extra_type IS NULL AND NOT is_wicket AND runs_bat = 6)::int AS sixes,
            COALESCE(AVG(total_runs) FILTER (WHERE extra_type = 'wide'), 1)::float AS wide_runs,
            COALESCE(AVG(total_runs) FILTER (WHERE extra_type = 'noball'), 1)::float AS noball_runs
     FROM balls WHERE match_id = $1`,
    [matchId],
  )
  return toDist(row[0] ?? null)
}

type Outcome = { wicket: boolean; legal: boolean; runs: number }

function sampleOutcome(rng: () => number, dist: OutcomeDist): Outcome {
  let roll = rng() * dist.total
  if ((roll -= dist.wicket) < 0) return { wicket: true, legal: true, runs: 0 }
  if ((roll -= dist.wide) < 0) return { wicket: false, legal: false, runs: Math.max(1, Math.round(dist.wideRuns)) }
  if ((roll -= dist.noball) < 0) return { wicket: false, legal: false, runs: Math.max(1, Math.round(dist.noballRuns)) }
  for (const bucket of dist.runs) {
    if ((roll -= bucket.weight) < 0) return { wicket: false, legal: true, runs: bucket.runs }
    continue
  }
  return { wicket: false, legal: true, runs: 0 }
}

type SimStart = {
  runs: number
  wickets: number
  ballsLeft: number
  wicketsLimit: number
}

function simulate(
  rng: () => number,
  dist: OutcomeDist,
  start: SimStart,
  target?: number,
): { runs: number; wickets: number; chased: boolean } {
  let runs = start.runs
  let wickets = start.wickets
  let balls = start.ballsLeft
  let guard = 0
  while (balls > 0 && wickets < start.wicketsLimit && guard < 1000) {
    guard += 1
    const outcome = sampleOutcome(rng, dist)
    if (!outcome.legal) {
      runs += outcome.runs
      if (target != null && runs >= target) return { runs, wickets, chased: true }
      continue
    }
    balls -= 1
    if (outcome.wicket) {
      wickets += 1
      continue
    }
    runs += outcome.runs
    if (target != null && runs >= target) return { runs, wickets, chased: true }
  }
  return { runs, wickets, chased: target != null && runs >= target }
}

function percentile(sorted: number[], fraction: number): number {
  if (sorted.length === 0) return 0
  const index = Math.min(sorted.length - 1, Math.max(0, Math.round((sorted.length - 1) * fraction)))
  return sorted[index]
}

function withArticle(pct: number): string {
  return /^(8|11|18)/.test(String(pct)) ? `an ${pct}%` : `a ${pct}%`
}

function buildHeadline(input: {
  innings: number
  teamAShort: string
  teamBShort: string
  battingShort: string
  bowlingShort: string
  favourite: Forecast['favourite']
  favPct: number
  projected: Forecast['projected']
  runs: number
  wickets: number
  target: number | null
}): string {
  const { battingShort, bowlingShort, favourite, favPct, projected } = input
  const favShort = favourite === 'teamA' ? input.teamAShort : input.teamBShort
  if (input.innings === 2 && input.target != null) {
    const need = input.target - input.runs
    if (need <= 0) return `${battingShort} have chased it down — ${input.runs}/${input.wickets} on the board.`
    if (projected.ballsLeft <= 0 || projected.wicketsLeft <= 0) {
      return `${bowlingShort} have closed it out at ${input.runs}/${input.wickets}.`
    }
    if (favourite === 'even') {
      return `${battingShort} need ${need} off ${projected.ballsLeft} — this one is on a knife edge.`
    }
    return `${battingShort} need ${need} off ${projected.ballsLeft}. ${favShort} are favoured at ${favPct}%.`
  }
  if (favourite === 'even') {
    return `${battingShort} project ${projected.runs} (${projected.low}–${projected.high}) and this one is a coin flip.`
  }
  const favTeamIsBatting = favourite === 'teamA'
  return favTeamIsBatting
    ? `${battingShort} project ${projected.runs} (${projected.low}–${projected.high}) and hold ${withArticle(favPct)} edge.`
    : `${battingShort} project ${projected.runs} (${projected.low}–${projected.high}); ${bowlingShort} are ${favPct}% to chase it.`
}

function computeForecast(m: MatchRow, dist: OutcomeDist, ballsObserved: number): Forecast {
  const teamAShort = teamShort(m.team_a)
  const teamBShort = teamShort(m.team_b)
  const battingTeam = battingTeamName(m)
  const bowlingTeam = bowlingTeamName(m)
  const battingShort = teamShort(battingTeam)
  const bowlingShort = teamShort(bowlingTeam)

  const ballsLeft = Math.max(0, m.overs_per_innings * 6 - m.legal_balls)
  const wicketsLeft = Math.max(0, m.wickets_per_innings - m.wickets)
  const fullBalls = m.overs_per_innings * 6
  const key = `${m.id}:${m.cycle}:${m.innings}:${m.runs}:${m.wickets}:${m.legal_balls}:${m.target ?? 'x'}`
  const cached = cache.get(key)
  if (cached) return cached

  const rng = mulberry32(hashString(key))
  const start: SimStart = {
    runs: m.runs,
    wickets: m.wickets,
    ballsLeft,
    wicketsLimit: m.wickets_per_innings,
  }
  const totals: number[] = []
  let teamAWinWeight = 0

  if (m.innings === 1) {
    for (let i = 0; i < FORECAST_SAMPLES; i += 1) {
      const first = simulate(rng, dist, start)
      totals.push(first.runs)
      const target = first.runs + 1
      const chase = simulate(
        rng,
        dist,
        { runs: 0, wickets: 0, ballsLeft: fullBalls, wicketsLimit: m.wickets_per_innings },
        target,
      )
      if (chase.chased) continue
      teamAWinWeight += chase.runs === target - 1 ? 0.5 : 1
    }
  } else {
    const target = m.target
    if (target != null && m.runs >= target) {
      teamAWinWeight = 0
      for (let i = 0; i < FORECAST_SAMPLES; i += 1) totals.push(m.runs)
    } else if (ballsLeft <= 0 || wicketsLeft <= 0) {
      teamAWinWeight = FORECAST_SAMPLES
      for (let i = 0; i < FORECAST_SAMPLES; i += 1) totals.push(m.runs)
    } else {
      let chaseWins = 0
      let ties = 0
      for (let i = 0; i < FORECAST_SAMPLES; i += 1) {
        // A chase ends the moment the target is passed, so the projected
        // finish is the score the innings would actually end on.
        const chase = simulate(rng, dist, start, target ?? undefined)
        totals.push(chase.runs)
        if (target != null && chase.runs >= target) chaseWins += 1
        else if (target != null && chase.runs === target - 1) ties += 1
      }
      // Team B is chasing, so Team A's share is the complement.
      const teamBShare = chaseWins + ties * 0.5
      teamAWinWeight = FORECAST_SAMPLES - teamBShare
    }
  }

  totals.sort((a, b) => a - b)
  const mean = totals.reduce((sum, value) => sum + value, 0) / Math.max(1, totals.length)
  const projectedRuns = Math.max(m.runs, Math.round(mean))
  const low = Math.max(m.runs, Math.min(projectedRuns, Math.round(percentile(totals, 0.1))))
  const high = Math.max(projectedRuns, Math.round(percentile(totals, 0.9)))

  let teamAPct = Math.round((teamAWinWeight / FORECAST_SAMPLES) * 100)
  teamAPct = Math.min(100, Math.max(0, teamAPct))
  const teamBPct = 100 - teamAPct
  const favourite: Forecast['favourite'] = Math.abs(teamAPct - teamBPct) <= 2 ? 'even' : teamAPct > teamBPct ? 'teamA' : 'teamB'
  const favPct = Math.max(teamAPct, teamBPct)

  const projected = { runs: projectedRuns, low, high, ballsLeft, wicketsLeft, target: m.target }
  const forecast: Forecast = {
    matchId: m.id,
    cycle: m.cycle,
    innings: m.innings,
    teamA: m.team_a,
    teamB: m.team_b,
    teamAShort,
    teamBShort,
    battingTeam,
    battingShort,
    bowlingTeam,
    bowlingShort,
    winProbability: { teamA: teamAPct, teamB: teamBPct },
    favourite,
    projected,
    headline: buildHeadline({
      innings: m.innings,
      teamAShort,
      teamBShort,
      battingShort,
      bowlingShort,
      favourite,
      favPct,
      projected,
      runs: m.runs,
      wickets: m.wickets,
      target: m.target,
    }),
    samples: FORECAST_SAMPLES,
    ballsObserved,
    updatedAt: new Date().toISOString(),
  }

  cache.set(key, forecast)
  if (cache.size > MAX_CACHE_ENTRIES) {
    const oldest = cache.keys().next().value
    if (oldest) cache.delete(oldest)
  }
  return forecast
}

export async function buildForecast(m: MatchRow): Promise<Forecast> {
  const { dist, ballsObserved } = await loadDistribution(m.id)
  return computeForecast(m, dist, ballsObserved)
}
