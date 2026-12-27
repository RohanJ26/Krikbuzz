import { oversText, runRate } from './cricket.js'
import { query } from './db.js'
import { round2 } from './facts.js'
import type { BallRow, InningsRow, MatchRow } from './types.js'

export type ProgressPoint = {
  runs: number
  wickets: number
  legalBalls: number
}

export type ProgressInnings = {
  innings: number
  battingTeam: string
  bowlingTeam: string
  runs: number
  wickets: number
  legalBalls: number
  overs: string
  runRate: number
  target: number | null
  completed: boolean
  points: ProgressPoint[]
}

export type ProgressComparison = {
  atBalls: number
  firstRuns: number
  firstWickets: number
  secondRuns: number
  secondWickets: number
  diff: number
}

export type MatchProgress = {
  matchId: string
  cycle: number
  currentInnings: number
  oversPerInnings: number
  totalBalls: number
  target: number | null
  innings: ProgressInnings[]
  comparison: ProgressComparison | null
}

function toPoints(balls: BallRow[]): ProgressPoint[] {
  const points: ProgressPoint[] = [{ runs: 0, wickets: 0, legalBalls: 0 }]
  for (const ball of balls) {
    const previous = points[points.length - 1]
    const next = { runs: ball.score_runs, wickets: ball.score_wickets, legalBalls: ball.score_legal_balls }
    if (
      previous.runs === next.runs &&
      previous.wickets === next.wickets &&
      previous.legalBalls === next.legalBalls
    ) {
      continue
    }
    points.push(next)
  }
  return points
}

export async function buildProgress(m: MatchRow): Promise<MatchProgress> {
  const [inningsRows, ballRows] = await Promise.all([
    query<InningsRow>(
      'SELECT * FROM innings WHERE match_id = $1 AND cycle = $2 ORDER BY innings ASC',
      [m.id, m.cycle],
    ),
    query<Pick<BallRow, 'innings' | 'score_runs' | 'score_wickets' | 'score_legal_balls'>>(
      `SELECT innings, score_runs, score_wickets, score_legal_balls
       FROM balls
       WHERE match_id = $1 AND cycle = $2
       ORDER BY seq ASC`,
      [m.id, m.cycle],
    ),
  ])

  const ballsByInnings = new Map<number, BallRow[]>()
  for (const ball of ballRows) {
    const list = ballsByInnings.get(ball.innings) ?? []
    list.push(ball as BallRow)
    ballsByInnings.set(ball.innings, list)
  }

  const rows: InningsRow[] = inningsRows.filter((row) => row.innings === 1 || row.innings === 2)
  if (!rows.some((row) => row.innings === m.innings)) {
    rows.push({
      id: 0,
      match_id: m.id,
      cycle: m.cycle,
      innings: m.innings,
      batting_team: m.innings === 1 ? m.team_a : m.team_b,
      bowling_team: m.innings === 1 ? m.team_b : m.team_a,
      runs: m.runs,
      wickets: m.wickets,
      legal_balls: m.legal_balls,
      extras: m.extras,
      target: m.target,
      completed: false,
      summary: null,
      highlights: null,
      created_at: new Date(),
      completed_at: null,
    })
  }
  rows.sort((a, b) => a.innings - b.innings)

  const innings: ProgressInnings[] = rows.map((row) => {
    const isCurrent = m.cycle === row.cycle && m.innings === row.innings
    const balls = ballsByInnings.get(row.innings) ?? []
    const points = toPoints(balls)
    const runs = isCurrent ? m.runs : row.runs
    const wickets = isCurrent ? m.wickets : row.wickets
    const legalBalls = isCurrent ? m.legal_balls : row.legal_balls
    const target = isCurrent ? m.target : row.target
    const last = points[points.length - 1]
    if (runs > last.runs || wickets > last.wickets || legalBalls > last.legalBalls) {
      points.push({ runs, wickets, legalBalls })
    }
    return {
      innings: row.innings,
      battingTeam: row.batting_team,
      bowlingTeam: row.bowling_team,
      runs,
      wickets,
      legalBalls,
      overs: oversText(legalBalls),
      runRate: round2(runRate(runs, legalBalls)),
      target,
      completed: row.completed,
      points,
    }
  })

  const first = innings.find((item) => item.innings === 1)
  const second = innings.find((item) => item.innings === 2)
  let comparison: ProgressComparison | null = null
  if (m.innings === 2 && first && second) {
    let par = first.points[0]
    for (const point of first.points) {
      if (point.legalBalls <= second.legalBalls) par = point
      else break
    }
    comparison = {
      atBalls: second.legalBalls,
      firstRuns: par.runs,
      firstWickets: par.wickets,
      secondRuns: second.runs,
      secondWickets: second.wickets,
      diff: second.runs - par.runs,
    }
  }

  return {
    matchId: m.id,
    cycle: m.cycle,
    currentInnings: m.innings,
    oversPerInnings: m.overs_per_innings,
    totalBalls: m.overs_per_innings * 6,
    target: m.target,
    innings,
    comparison,
  }
}
