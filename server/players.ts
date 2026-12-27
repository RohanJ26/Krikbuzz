import { oversText, runRate } from './cricket.js'
import { query } from './db.js'
import {
  buildScorecard,
  currentBowler,
  getInningsRow,
  round2,
} from './facts.js'
import { teamByName, teamShort } from './teams.js'
import type { MatchRow, Scorecard } from './types.js'

export type PlayerRole = 'Batter' | 'Bowler'
export type LiveRole = 'striker' | 'nonStriker' | 'bowler'

type BattingLogRow = {
  cycle: number
  innings: number
  name: string
  runs: number
  balls: number
  fours: number
  sixes: number
  out: boolean
}

type BowlingLogRow = {
  cycle: number
  innings: number
  name: string
  balls: number
  runs: number
  wickets: number
  wides: number
  no_balls: number
}

type PlayerLogs = {
  gamesCovered: number
  firstGame: number | null
  lastGame: number | null
  batting: BattingLogRow[]
  bowling: BowlingLogRow[]
}

async function loadLogs(matchId: string): Promise<PlayerLogs> {
  const [batting, bowling, span] = await Promise.all([
    query<BattingLogRow>(
      `SELECT b.cycle, b.innings, b.batter AS name,
              COALESCE(SUM(b.runs_bat), 0)::int AS runs,
              COUNT(*) FILTER (WHERE b.legal OR b.extra_type = 'noball')::int AS balls,
              COUNT(*) FILTER (WHERE b.runs_bat = 4)::int AS fours,
              COUNT(*) FILTER (WHERE b.runs_bat = 6)::int AS sixes,
              BOOL_OR(b.is_wicket) AS out
       FROM balls b
       WHERE b.match_id = $1
       GROUP BY b.cycle, b.innings, b.batter
       ORDER BY b.cycle ASC, b.innings ASC`,
      [matchId],
    ),
    query<BowlingLogRow>(
      `SELECT b.cycle, b.innings, b.bowler AS name,
              COUNT(*) FILTER (WHERE b.legal)::int AS balls,
              COALESCE(SUM(b.total_runs), 0)::int AS runs,
              COUNT(*) FILTER (WHERE b.is_wicket AND b.wicket_type <> 'run out')::int AS wickets,
              COUNT(*) FILTER (WHERE b.extra_type = 'wide')::int AS wides,
              COUNT(*) FILTER (WHERE b.extra_type = 'noball')::int AS no_balls
       FROM balls b
       WHERE b.match_id = $1
       GROUP BY b.cycle, b.innings, b.bowler
       ORDER BY b.cycle ASC, b.innings ASC`,
      [matchId],
    ),
    query<{ games: number; first_game: number | null; last_game: number | null }>(
      `SELECT COUNT(DISTINCT cycle)::int AS games,
              MIN(cycle)::int AS first_game,
              MAX(cycle)::int AS last_game
       FROM balls
       WHERE match_id = $1`,
      [matchId],
    ),
  ])
  const summary = span[0]
  return {
    gamesCovered: summary?.games ?? 0,
    firstGame: summary?.first_game ?? null,
    lastGame: summary?.last_game ?? null,
    batting,
    bowling,
  }
}

function liveRoleFor(match: MatchRow, name: string): LiveRole | null {
  if (name === match.striker) return 'striker'
  if (name === match.non_striker) return 'nonStriker'
  if (name === currentBowler(match)) return 'bowler'
  return null
}

function squadPlayer(match: MatchRow, name: string, role: PlayerRole, logs: PlayerLogs) {
  const batting = logs.batting.filter((row) => row.name === name)
  const bowling = logs.bowling.filter((row) => row.name === name)
  const cycles = new Set<number>([...batting.map((row) => row.cycle), ...bowling.map((row) => row.cycle)])
  const runs = batting.reduce((sum, row) => sum + row.runs, 0)
  const ballsFaced = batting.reduce((sum, row) => sum + row.balls, 0)
  const ballsBowled = bowling.reduce((sum, row) => sum + row.balls, 0)
  const runsConceded = bowling.reduce((sum, row) => sum + row.runs, 0)
  const wickets = bowling.reduce((sum, row) => sum + row.wickets, 0)
  return {
    name,
    role,
    matches: cycles.size,
    runs,
    ballsFaced,
    strikeRate: ballsFaced > 0 ? round2((runs / ballsFaced) * 100) : 0,
    fours: batting.reduce((sum, row) => sum + row.fours, 0),
    sixes: batting.reduce((sum, row) => sum + row.sixes, 0),
    wickets,
    ballsBowled,
    overs: oversText(ballsBowled),
    economy: ballsBowled > 0 ? round2((runsConceded / ballsBowled) * 6) : 0,
    liveRole: liveRoleFor(match, name),
  }
}

export type SquadPlayer = ReturnType<typeof squadPlayer>

export async function getMatchSquads(match: MatchRow) {
  const logs = await loadLogs(match.id)
  const teams = [match.team_a, match.team_b].map((teamName) => {
    const team = teamByName(teamName)
    return {
      name: team.name,
      short: team.short,
      players: [
        ...team.batters.map((name) => squadPlayer(match, name, 'Batter' as const, logs)),
        ...team.bowlers.map((name) => squadPlayer(match, name, 'Bowler' as const, logs)),
      ],
    }
  })
  return {
    matchId: match.id,
    gamesCovered: logs.gamesCovered,
    firstGame: logs.firstGame,
    lastGame: logs.lastGame,
    teams,
  }
}

export type MatchSquads = Awaited<ReturnType<typeof getMatchSquads>>

function findPlayer(match: MatchRow, name: string): { team: string; role: PlayerRole } | null {
  for (const teamName of [match.team_a, match.team_b]) {
    const team = teamByName(teamName)
    if (team.batters.includes(name)) return { team: team.name, role: 'Batter' }
    if (team.bowlers.includes(name)) return { team: team.name, role: 'Bowler' }
  }
  return null
}

export async function getPlayerTournamentStats(match: MatchRow, name: string) {
  const player = findPlayer(match, name)
  if (!player) return null
  const logs = await loadLogs(match.id)
  const batting = logs.batting
    .filter((row) => row.name === name)
    .map((row) => ({
      cycle: row.cycle,
      innings: row.innings,
      runs: row.runs,
      balls: row.balls,
      fours: row.fours,
      sixes: row.sixes,
      out: row.out,
      strikeRate: row.balls > 0 ? round2((row.runs / row.balls) * 100) : 0,
    }))
  const spells = logs.bowling
    .filter((row) => row.name === name)
    .map((row) => ({
      cycle: row.cycle,
      innings: row.innings,
      balls: row.balls,
      runs: row.runs,
      wickets: row.wickets,
      economy: row.balls > 0 ? round2((row.runs / row.balls) * 6) : 0,
    }))

  const cycles = new Set<number>([...batting.map((row) => row.cycle), ...spells.map((row) => row.cycle)])

  let battingSummary = null
  if (batting.length > 0) {
    const runs = batting.reduce((sum, row) => sum + row.runs, 0)
    const balls = batting.reduce((sum, row) => sum + row.balls, 0)
    const fours = batting.reduce((sum, row) => sum + row.fours, 0)
    const sixes = batting.reduce((sum, row) => sum + row.sixes, 0)
    const outs = batting.filter((row) => row.out).length
    battingSummary = {
      innings: batting.length,
      runs,
      balls,
      fours,
      sixes,
      fifties: batting.filter((row) => row.runs >= 50 && row.runs < 100).length,
      hundreds: batting.filter((row) => row.runs >= 100).length,
      highest: batting.reduce((max, row) => Math.max(max, row.runs), 0),
      outs,
      notOuts: batting.length - outs,
      strikeRate: balls > 0 ? round2((runs / balls) * 100) : 0,
      average: outs > 0 ? round2(runs / outs) : null,
    }
  }

  let bowlingSummary = null
  if (spells.length > 0) {
    const balls = spells.reduce((sum, row) => sum + row.balls, 0)
    const runs = spells.reduce((sum, row) => sum + row.runs, 0)
    const wickets = spells.reduce((sum, row) => sum + row.wickets, 0)
    const best = [...spells].sort((a, b) => b.wickets - a.wickets || a.runs - b.runs)[0] ?? null
    const rawRows = logs.bowling.filter((row) => row.name === name)
    bowlingSummary = {
      innings: spells.length,
      balls,
      overs: oversText(balls),
      runs,
      wickets,
      wides: rawRows.reduce((sum, row) => sum + row.wides, 0),
      noBalls: rawRows.reduce((sum, row) => sum + row.no_balls, 0),
      economy: balls > 0 ? round2((runs / balls) * 6) : 0,
      average: wickets > 0 ? round2(runs / wickets) : null,
      strikeRate: wickets > 0 ? round2(balls / wickets) : null,
      best: best ? { wickets: best.wickets, runs: best.runs } : null,
      threeWicketHauls: spells.filter((row) => row.wickets >= 3).length,
    }
  }

  return {
    name,
    team: player.team,
    teamShort: teamShort(player.team),
    role: player.role,
    liveRole: liveRoleFor(match, name),
    matches: cycles.size,
    gamesCovered: logs.gamesCovered,
    firstGame: logs.firstGame,
    lastGame: logs.lastGame,
    batting: battingSummary,
    bowling: bowlingSummary,
    recentBatting: [...batting].reverse().slice(0, 5),
    recentBowling: [...spells].reverse().slice(0, 5),
  }
}

export type PlayerTournamentStats = NonNullable<Awaited<ReturnType<typeof getPlayerTournamentStats>>>

export type ScorecardInnings = {
  innings: number
  battingTeam: string
  battingTeamShort: string
  bowlingTeam: string
  bowlingTeamShort: string
  runs: number
  wickets: number
  legalBalls: number
  overs: string
  extras: number
  runRate: number
  target: number | null
  completed: boolean
  current: boolean
  scorecard: Scorecard
}

type InningsTotals = {
  runs: number
  wickets: number
  legal_balls: number
  extras: number
}

async function ballTotals(matchId: string, cycle: number, innings: number): Promise<InningsTotals> {
  const rows = await query<InningsTotals>(
    `SELECT COALESCE(SUM(total_runs), 0)::int AS runs,
            COUNT(*) FILTER (WHERE is_wicket)::int AS wickets,
            COUNT(*) FILTER (WHERE legal)::int AS legal_balls,
            COALESCE(SUM(extras), 0)::int AS extras
     FROM balls
     WHERE match_id = $1 AND cycle = $2 AND innings = $3`,
    [matchId, cycle, innings],
  )
  return rows[0] ?? { runs: 0, wickets: 0, legal_balls: 0, extras: 0 }
}

function inningsPayload(
  match: MatchRow,
  innings: 1 | 2,
  totals: { runs: number; wickets: number; legalBalls: number; extras: number; target: number | null; completed: boolean },
  scorecard: Scorecard,
): ScorecardInnings {
  const battingTeam = innings === 1 ? match.team_a : match.team_b
  const bowlingTeam = innings === 1 ? match.team_b : match.team_a
  return {
    innings,
    battingTeam,
    battingTeamShort: teamShort(battingTeam),
    bowlingTeam,
    bowlingTeamShort: teamShort(bowlingTeam),
    runs: totals.runs,
    wickets: totals.wickets,
    legalBalls: totals.legalBalls,
    overs: oversText(totals.legalBalls),
    extras: totals.extras,
    runRate: round2(runRate(totals.runs, totals.legalBalls)),
    target: totals.target,
    completed: totals.completed,
    current: match.innings === innings,
    scorecard,
  }
}

export async function getMatchScorecard(match: MatchRow) {
  const current = match.innings === 2 ? 2 : 1
  const [firstCard, secondCard, firstRow] = await Promise.all([
    buildScorecard(match.id, match.cycle, 1, current === 1 ? { live: match } : {}),
    current === 2 ? buildScorecard(match.id, match.cycle, 2, { live: match }) : Promise.resolve(null),
    getInningsRow(match.id, match.cycle, 1),
  ])

  const innings: ScorecardInnings[] = []

  if (current === 1) {
    innings.push(
      inningsPayload(
        match,
        1,
        {
          runs: match.runs,
          wickets: match.wickets,
          legalBalls: match.legal_balls,
          extras: match.extras,
          target: match.target,
          completed: false,
        },
        firstCard,
      ),
    )
  } else {
    const firstTotals: InningsTotals = firstRow
      ? {
          runs: firstRow.runs,
          wickets: firstRow.wickets,
          legal_balls: firstRow.legal_balls,
          extras: firstRow.extras,
        }
      : await ballTotals(match.id, match.cycle, 1)
    innings.push(
      inningsPayload(
        match,
        1,
        {
          runs: firstTotals.runs,
          wickets: firstTotals.wickets,
          legalBalls: firstTotals.legal_balls,
          extras: firstTotals.extras,
          target: firstRow?.target ?? null,
          completed: true,
        },
        firstCard,
      ),
    )
    if (secondCard) {
      innings.push(
        inningsPayload(
          match,
          2,
          {
            runs: match.runs,
            wickets: match.wickets,
            legalBalls: match.legal_balls,
            extras: match.extras,
            target: match.target,
            completed: false,
          },
          secondCard,
        ),
      )
    }
  }

  return {
    matchId: match.id,
    cycle: match.cycle,
    currentInnings: current,
    oversPerInnings: match.overs_per_innings,
    wicketsPerInnings: match.wickets_per_innings,
    innings,
  }
}

export type MatchScorecard = Awaited<ReturnType<typeof getMatchScorecard>>
