import { computeResult, oversText, runRate } from './cricket.js'
import { query } from './db.js'
import {
  buildScorecard,
  getFallOfWickets,
  getMatchRow,
  getTopBowlers,
  getTopScorers,
  publicMatch,
  round2,
  toIso,
} from './facts.js'
import { serializeBall, type BallEvent } from './state.js'
import { teamShort } from './teams.js'
import type { BallRow, InningsRow, MatchRow, Scorecard } from './types.js'

export type ArchiveInningsScore = {
  innings: number
  battingTeam: string
  battingTeamShort: string
  bowlingTeam: string
  runs: number
  wickets: number
  legalBalls: number
  overs: string
  extras: number
  runRate: number
  target: number | null
  completed: boolean
  summary: string | null
  highlights: string[]
  startedAt: string | null
  completedAt: string | null
}

export type OverSummary = {
  over: number
  runs: number
  legalBalls: number
  wickets: number
  deliveries: number
  cumulativeRuns: number
}

export type FallOfWicket = {
  seq: number
  label: string
  batter: string
  bowler: string
  wicketType: string
  score: number
  wickets: number
}

export type ArchiveInningsDetail = ArchiveInningsScore & {
  scorecard: Scorecard | null
  overByOver: OverSummary[]
  fallOfWickets: FallOfWicket[]
}

export type ArchiveGameSummary = {
  matchId: string
  gameNumber: number
  title: string
  venue: string
  teamA: string
  teamB: string
  teamAShort: string
  teamBShort: string
  startedAt: string | null
  completedAt: string | null
  result: string | null
  winner: string | null
  margin: string | null
  innings: ArchiveInningsScore[]
  hasScorecard: boolean
}

export type SeriesLedger = {
  gamesPlayed: number
  teamAWins: number
  teamBWins: number
  ties: number
  highestTotal: {
    team: string
    teamShort: string
    runs: number
    wickets: number
    legalBalls: number
    overs: string
    gameNumber: number
    innings: number
  } | null
  averageFirstInnings: number | null
  streak: { team: string | null; teamShort: string | null; length: number }
}

export type PlayerOfMatch = {
  name: string
  team: string
  teamShort: string
  impact: number
  runs: number
  balls: number
  fours: number
  sixes: number
  wickets: number
  ballsBowled: number
  runsConceded: number
  economy: number | null
}

export type ArchiveGameDetail = Omit<ArchiveGameSummary, 'innings'> & {
  innings: ArchiveInningsDetail[]
  topScorers: Awaited<ReturnType<typeof getTopScorers>>
  topBowlers: Awaited<ReturnType<typeof getTopBowlers>>
  playerOfTheMatch: PlayerOfMatch | null
  balls: BallEvent[]
  olderGame: number | null
  newerGame: number | null
}

export type ArchiveGameLookup =
  | { kind: 'match_not_found' }
  | { kind: 'not_found' }
  | { kind: 'live'; liveGameNumber: number }
  | { kind: 'ok'; match: ReturnType<typeof publicMatch>; game: ArchiveGameDetail }

type GameOutcome = {
  result: string
  winner: string | null
  margin: string
  target: number
}

function inningsScore(row: InningsRow): ArchiveInningsScore {
  return {
    innings: row.innings,
    battingTeam: row.batting_team,
    battingTeamShort: teamShort(row.batting_team),
    bowlingTeam: row.bowling_team,
    runs: row.runs,
    wickets: row.wickets,
    legalBalls: row.legal_balls,
    overs: oversText(row.legal_balls),
    extras: row.extras,
    runRate: round2(runRate(row.runs, row.legal_balls)),
    target: row.target,
    completed: row.completed,
    summary: row.summary ?? null,
    highlights: Array.isArray(row.highlights) ? row.highlights : [],
    startedAt: toIso(row.created_at),
    completedAt: toIso(row.completed_at),
  }
}

function gameOutcome(match: MatchRow, first: InningsRow, second: InningsRow): GameOutcome {
  const target = second.target ?? first.runs + 1
  const result = computeResult(
    first.batting_team,
    second.batting_team,
    second.target,
    second.runs,
    second.wickets,
    match.wickets_per_innings,
  )
  if (second.runs >= target) {
    const wicketsLeft = Math.max(0, match.wickets_per_innings - second.wickets)
    return {
      result,
      winner: second.batting_team,
      margin: `by ${wicketsLeft} ${wicketsLeft === 1 ? 'wicket' : 'wickets'}`,
      target,
    }
  }
  if (second.runs === target - 1) {
    return { result, winner: null, margin: 'Tie', target }
  }
  const runs = target - 1 - second.runs
  return {
    result,
    winner: first.batting_team,
    margin: `by ${runs} ${runs === 1 ? 'run' : 'runs'}`,
    target,
  }
}

function buildSeriesLedger(match: MatchRow, games: ArchiveGameSummary[]): SeriesLedger {
  const chronological = [...games].sort((a, b) => a.gameNumber - b.gameNumber)
  let teamAWins = 0
  let teamBWins = 0
  let ties = 0
  let highestTotal: SeriesLedger['highestTotal'] = null
  let firstInningsRuns = 0
  let firstInningsCount = 0
  let streak: SeriesLedger['streak'] = { team: null, teamShort: null, length: 0 }

  for (const game of chronological) {
    if (game.winner === match.team_a) teamAWins += 1
    else if (game.winner === match.team_b) teamBWins += 1
    else ties += 1

    if (game.winner) {
      streak =
        game.winner === streak.team
          ? { ...streak, length: streak.length + 1 }
          : { team: game.winner, teamShort: teamShort(game.winner), length: 1 }
    } else {
      streak = { team: null, teamShort: null, length: 0 }
    }

    for (const innings of game.innings) {
      const better =
        !highestTotal ||
        innings.runs > highestTotal.runs ||
        (innings.runs === highestTotal.runs && innings.legalBalls < highestTotal.legalBalls)
      if (better) {
        highestTotal = {
          team: innings.battingTeam,
          teamShort: innings.battingTeamShort,
          runs: innings.runs,
          wickets: innings.wickets,
          legalBalls: innings.legalBalls,
          overs: innings.overs,
          gameNumber: game.gameNumber,
          innings: innings.innings,
        }
      }
    }

    const first = game.innings.find((innings) => innings.innings === 1)
    if (first) {
      firstInningsRuns += first.runs
      firstInningsCount += 1
    }
  }

  return {
    gamesPlayed: games.length,
    teamAWins,
    teamBWins,
    ties,
    highestTotal,
    averageFirstInnings: firstInningsCount > 0 ? round2(firstInningsRuns / firstInningsCount) : null,
    streak,
  }
}

export async function listArchive(matchId: string, limit = 100) {
  const match = await getMatchRow(matchId)
  if (!match) return null
  const safeLimit = Math.min(Math.max(1, limit), 200)

  const [inningsRows, ballRows] = await Promise.all([
    query<InningsRow>(
      'SELECT * FROM innings WHERE match_id = $1 AND cycle < $2 ORDER BY cycle ASC, innings ASC',
      [matchId, match.cycle],
    ),
    query<{ cycle: number; balls: number }>(
      'SELECT cycle, COUNT(*)::int AS balls FROM balls WHERE match_id = $1 AND cycle < $2 GROUP BY cycle',
      [matchId, match.cycle],
    ),
  ])

  const byCycle = new Map<number, Map<number, InningsRow>>()
  for (const row of inningsRows) {
    const cycle = byCycle.get(row.cycle) ?? new Map<number, InningsRow>()
    cycle.set(row.innings, row)
    byCycle.set(row.cycle, cycle)
  }
  const detailedCycles = new Set(ballRows.filter((row) => row.balls > 0).map((row) => row.cycle))

  const games: ArchiveGameSummary[] = []
  for (const [cycle, rows] of byCycle) {
    const first = rows.get(1)
    const second = rows.get(2)
    if (!first || !second) continue
    const outcome = gameOutcome(match, first, second)
    games.push({
      matchId: match.id,
      gameNumber: cycle,
      title: match.title,
      venue: match.venue,
      teamA: match.team_a,
      teamB: match.team_b,
      teamAShort: teamShort(match.team_a),
      teamBShort: teamShort(match.team_b),
      startedAt: toIso(first.created_at),
      completedAt: toIso(second.completed_at ?? second.created_at),
      result: outcome.result,
      winner: outcome.winner,
      margin: outcome.margin,
      innings: [inningsScore(first), inningsScore(second)],
      hasScorecard: detailedCycles.has(cycle),
    })
  }

  games.sort((a, b) => {
    const timeA = Date.parse(a.completedAt ?? a.startedAt ?? '') || 0
    const timeB = Date.parse(b.completedAt ?? b.startedAt ?? '') || 0
    return timeB - timeA || b.gameNumber - a.gameNumber
  })

  const series = buildSeriesLedger(match, games)
  return { match: publicMatch(match), series, games: games.slice(0, safeLimit) }
}

type OverRow = {
  innings: number
  over: number
  runs: number
  legal_balls: number
  wickets: number
  deliveries: number
}

function groupOvers(rows: OverRow[]): Record<number, OverSummary[]> {
  const out: Record<number, OverSummary[]> = {}
  let currentInnings = -1
  let cumulative = 0
  for (const row of rows) {
    if (row.innings !== currentInnings) {
      currentInnings = row.innings
      cumulative = 0
    }
    cumulative += row.runs
    const list = (out[row.innings] ??= [])
    list.push({
      over: row.over,
      runs: row.runs,
      legalBalls: row.legal_balls,
      wickets: row.wickets,
      deliveries: row.deliveries,
      cumulativeRuns: cumulative,
    })
  }
  return out
}

function pickPlayerOfTheMatch(match: MatchRow, firstCard: Scorecard, secondCard: Scorecard): PlayerOfMatch | null {
  const tally = new Map<string, PlayerOfMatch>()
  const ensure = (name: string, team: string): PlayerOfMatch => {
    const existing = tally.get(name)
    if (existing) return existing
    const created: PlayerOfMatch = {
      name,
      team,
      teamShort: teamShort(team),
      impact: 0,
      runs: 0,
      balls: 0,
      fours: 0,
      sixes: 0,
      wickets: 0,
      ballsBowled: 0,
      runsConceded: 0,
      economy: null,
    }
    tally.set(name, created)
    return created
  }

  const cards: Array<{ innings: number; card: Scorecard }> = [
    { innings: 1, card: firstCard },
    { innings: 2, card: secondCard },
  ]
  for (const { innings, card } of cards) {
    const battingTeam = innings === 1 ? match.team_a : match.team_b
    const bowlingTeam = innings === 1 ? match.team_b : match.team_a
    for (const line of card.batting) {
      const player = ensure(line.name, battingTeam)
      player.runs += line.runs
      player.balls += line.balls
      player.fours += line.fours
      player.sixes += line.sixes
    }
    for (const line of card.bowling) {
      const player = ensure(line.name, bowlingTeam)
      player.wickets += line.wickets
      player.ballsBowled += line.balls
      player.runsConceded += line.runs
    }
  }

  const players = Array.from(tally.values()).map((player) => ({
    ...player,
    impact: player.runs + player.wickets * 25 + player.fours * 2 + player.sixes * 4,
    economy: player.ballsBowled > 0 ? round2((player.runsConceded / player.ballsBowled) * 6) : null,
  }))
  players.sort((a, b) => b.impact - a.impact || b.runs - a.runs || a.name.localeCompare(b.name))
  return players[0] ?? null
}

export async function getArchiveGame(matchId: string, gameNumber: number): Promise<ArchiveGameLookup> {
  const match = await getMatchRow(matchId)
  if (!match) return { kind: 'match_not_found' }
  if (gameNumber === match.cycle) return { kind: 'live', liveGameNumber: match.cycle }
  if (!Number.isInteger(gameNumber) || gameNumber < 1 || gameNumber > match.cycle) return { kind: 'not_found' }

  const inningsRows = await query<InningsRow>(
    'SELECT * FROM innings WHERE match_id = $1 AND cycle = $2 ORDER BY innings ASC',
    [matchId, gameNumber],
  )
  const first = inningsRows.find((row) => row.innings === 1)
  const second = inningsRows.find((row) => row.innings === 2)
  if (!first || !second) return { kind: 'not_found' }

  const outcome = gameOutcome(match, first, second)

  const [ballStats, siblings] = await Promise.all([
    query<{ innings: number; balls: number }>(
      'SELECT innings, COUNT(*)::int AS balls FROM balls WHERE match_id = $1 AND cycle = $2 GROUP BY innings',
      [matchId, gameNumber],
    ),
    query<{ cycle: number }>(
      'SELECT DISTINCT cycle FROM innings WHERE match_id = $1 AND cycle < $2 ORDER BY cycle ASC',
      [matchId, match.cycle],
    ),
  ])
  const hasScorecard = ballStats.some((row) => row.balls > 0)
  const completedCycles = siblings.map((row) => row.cycle)
  const olderGame = [...completedCycles].reverse().find((cycle) => cycle < gameNumber) ?? null
  const newerGame = completedCycles.find((cycle) => cycle > gameNumber) ?? null

  let scorecards: Record<number, Scorecard> = {}
  let fows: Record<number, FallOfWicket[]> = {}
  let overs: Record<number, OverSummary[]> = {}
  let balls: BallEvent[] = []
  let topScorers: ArchiveGameDetail['topScorers'] = []
  let topBowlers: ArchiveGameDetail['topBowlers'] = []
  let playerOfTheMatch: PlayerOfMatch | null = null

  if (hasScorecard) {
    const [firstCard, secondCard, firstFow, secondFow, overRows, ballRows, scorers, bowlers] = await Promise.all([
      buildScorecard(matchId, gameNumber, 1),
      buildScorecard(matchId, gameNumber, 2),
      getFallOfWickets(matchId, gameNumber, 1),
      getFallOfWickets(matchId, gameNumber, 2),
      query<OverRow>(
        `SELECT innings, over,
                COALESCE(SUM(total_runs), 0)::int AS runs,
                COUNT(*) FILTER (WHERE legal)::int AS legal_balls,
                COUNT(*) FILTER (WHERE is_wicket)::int AS wickets,
                COUNT(*)::int AS deliveries
         FROM balls
         WHERE match_id = $1 AND cycle = $2
         GROUP BY innings, over
         ORDER BY innings ASC, over ASC`,
        [matchId, gameNumber],
      ),
      query<BallRow>('SELECT * FROM balls WHERE match_id = $1 AND cycle = $2 ORDER BY seq ASC', [matchId, gameNumber]),
      getTopScorers(matchId, gameNumber, 5),
      getTopBowlers(matchId, gameNumber, 5),
    ])

    const toFow = (rows: Awaited<ReturnType<typeof getFallOfWickets>>): FallOfWicket[] =>
      rows.map((row) => ({
        seq: row.seq,
        label: row.label,
        batter: row.batter,
        bowler: row.bowler,
        wicketType: row.wicket_type,
        score: row.score,
        wickets: row.wickets,
      }))

    scorecards = { 1: firstCard, 2: secondCard }
    fows = { 1: toFow(firstFow), 2: toFow(secondFow) }
    overs = groupOvers(overRows)
    balls = ballRows.map(serializeBall)
    topScorers = scorers
    topBowlers = bowlers
    playerOfTheMatch = pickPlayerOfTheMatch(match, firstCard, secondCard)
  }

  const detailInnings: ArchiveInningsDetail[] = [first, second].map((row) => ({
    ...inningsScore(row),
    scorecard: scorecards[row.innings] ?? null,
    overByOver: overs[row.innings] ?? [],
    fallOfWickets: fows[row.innings] ?? [],
  }))

  const game: ArchiveGameDetail = {
    matchId: match.id,
    gameNumber,
    title: match.title,
    venue: match.venue,
    teamA: match.team_a,
    teamB: match.team_b,
    teamAShort: teamShort(match.team_a),
    teamBShort: teamShort(match.team_b),
    startedAt: toIso(first.created_at),
    completedAt: toIso(second.completed_at ?? second.created_at),
    result: outcome.result,
    winner: outcome.winner,
    margin: outcome.margin,
    hasScorecard,
    innings: detailInnings,
    topScorers,
    topBowlers,
    playerOfTheMatch,
    balls,
    olderGame,
    newerGame,
  }

  return { kind: 'ok', match: publicMatch(match), game }
}
