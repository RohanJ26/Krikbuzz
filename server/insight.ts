import { query } from './db.js'
import { computeResult, oversText, requiredRate, runRate, type CommentaryInput } from './cricket.js'
import {
  buildScorecard,
  getBoundaryLeaders,
  getFallOfWickets,
  getInningsRow,
  getLeaderboard,
  getMatchRow,
  getOverFacts,
  getPartnership,
  getPlayerStats,
  getRecentBalls,
  getTopBowlers,
  getTopScorers,
  round2,
} from './facts.js'
import { CHARGERS, METEORS, battingTeamName, bowlingTeamName, teamShort } from './teams.js'
import type { BattingLine, BowlingLine, Scorecard, MatchRow } from './types.js'

export const REFUSAL = "I can only answer questions using this match's stored data."

export type LocalAnswer = { answer: string; supported: boolean }

export type InningsFacts = {
  matchId: string
  cycle: number
  innings: number
  battingTeam: string
  bowlingTeam: string
  oversPerInnings: number
  score: {
    runs: number
    wickets: number
    legalBalls: number
    overs: string
    extras: number
    target: number | null
    runRate: number
    completed: boolean
  }
  result: string | null
  topScorer: BattingLine | null
  bestBowler: BowlingLine | null
  scorecard: Scorecard
  fallOfWickets: Awaited<ReturnType<typeof getFallOfWickets>>
  overByOver: Array<{ over: number; overLabel: string; runs: number; legalBalls: number }>
  topOver: { over: number; overLabel: string; runs: number } | null
  boundaries: { fours: number; sixes: number }
}

export async function buildInningsFacts(matchId: string, cycle: number, innings: number): Promise<InningsFacts | null> {
  const m = await getMatchRow(matchId)
  if (!m) return null
  const inning = await getInningsRow(matchId, cycle, innings)
  const battingTeam = innings === 1 ? m.team_a : m.team_b
  const bowlingTeam = innings === 1 ? m.team_b : m.team_a
  const [scorecard, fallOfWickets, overRows] = await Promise.all([
    buildScorecard(matchId, cycle, innings),
    getFallOfWickets(matchId, cycle, innings),
    query<{ over: number; runs: number; legal_balls: number }>(
      `SELECT over, COALESCE(SUM(total_runs), 0)::int AS runs,
              COUNT(*) FILTER (WHERE legal)::int AS legal_balls
       FROM balls
       WHERE match_id = $1 AND cycle = $2 AND innings = $3
       GROUP BY over ORDER BY over ASC`,
      [matchId, cycle, innings],
    ),
  ])

  const runs = inning?.runs ?? 0
  const wickets = inning?.wickets ?? 0
  const legalBalls = inning?.legal_balls ?? 0
  const extras = inning?.extras ?? 0
  const target = inning?.target ?? null
  const completed = Boolean(inning?.completed)

  const topScorer =
    scorecard.batting.length > 0
      ? [...scorecard.batting].sort((a, b) => b.runs - a.runs || a.balls - b.balls || a.name.localeCompare(b.name))[0]
      : null
  const bestBowler =
    scorecard.bowling.length > 0
      ? [...scorecard.bowling].sort((a, b) => b.wickets - a.wickets || a.runs - b.runs || a.name.localeCompare(b.name))[0]
      : null
  const overByOver = overRows.map((row) => ({
    over: row.over,
    overLabel: `Over ${row.over + 1}`,
    runs: row.runs,
    legalBalls: row.legal_balls,
  }))
  const topOver =
    overByOver.length > 0
      ? [...overByOver].sort((a, b) => b.runs - a.runs || a.over - b.over)[0]
      : null
  const boundaries = scorecard.batting.reduce(
    (sum, line) => ({ fours: sum.fours + line.fours, sixes: sum.sixes + line.sixes }),
    { fours: 0, sixes: 0 },
  )

  return {
    matchId,
    cycle,
    innings,
    battingTeam,
    bowlingTeam,
    oversPerInnings: m.overs_per_innings,
    score: {
      runs,
      wickets,
      legalBalls,
      overs: oversText(legalBalls),
      extras,
      target,
      runRate: round2(runRate(runs, legalBalls)),
      completed,
    },
    result:
      innings === 2 && completed && target != null
        ? computeResult(m.team_a, m.team_b, target, runs, wickets, m.wickets_per_innings)
        : null,
    topScorer,
    bestBowler,
    scorecard,
    fallOfWickets,
    overByOver,
    topOver: topOver ? { over: topOver.over, overLabel: topOver.overLabel, runs: topOver.runs } : null,
    boundaries,
  }
}

export function localInningsSummary(facts: InningsFacts): { summary: string; highlights: string[] } {
  const { score, battingTeam, topScorer, bestBowler, topOver, boundaries } = facts
  const highlights: string[] = []

  let summary = `${battingTeam} ${score.completed ? 'finished' : 'are'} on ${score.runs}/${score.wickets} after ${score.overs} overs`
  if (score.target != null) {
    if (score.runs >= score.target) {
      summary += `, chasing down ${score.target}.`
    } else {
      summary += `, ${score.target - score.runs} short of the ${score.target} target.`
    }
  } else {
    summary += '.'
  }
  if (topScorer) {
    summary += ` ${topScorer.name} top-scored with ${topScorer.runs} off ${topScorer.balls} balls.`
    highlights.push(
      `${topScorer.name}: ${topScorer.runs} runs from ${topScorer.balls} balls (strike rate ${topScorer.strikeRate}).`,
    )
  }
  if (bestBowler) {
    summary += ` ${bestBowler.name} led the bowling with ${bestBowler.wickets}/${bestBowler.runs} from ${bestBowler.overs} overs.`
    highlights.push(`${bestBowler.name}: ${bestBowler.wickets}/${bestBowler.runs} from ${bestBowler.overs} overs.`)
  }
  if (topOver) {
    highlights.push(`${topOver.overLabel} was the costliest with ${topOver.runs} runs.`)
  } else {
    highlights.push(`Boundaries: ${boundaries.fours} fours and ${boundaries.sixes} sixes.`)
  }
  if (facts.result) highlights.push(facts.result + '.')

  return { summary: summary.replace(/\s+/g, ' ').trim(), highlights: highlights.slice(0, 3) }
}

const ROSTER: Array<{ name: string; team: string }> = [
  ...METEORS.batters.map((name) => ({ name, team: METEORS.name })),
  ...METEORS.bowlers.map((name) => ({ name, team: METEORS.name })),
  ...CHARGERS.batters.map((name) => ({ name, team: CHARGERS.name })),
  ...CHARGERS.bowlers.map((name) => ({ name, team: CHARGERS.name })),
]

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export function findPlayerInQuestion(question: string): { name: string; team: string } | null {
  const normalized = question.toLowerCase()
  for (const player of ROSTER) {
    const full = player.name.toLowerCase()
    if (normalized.includes(full)) return player
  }
  for (const player of ROSTER) {
    const last = player.name.toLowerCase().split(' ').slice(-1)[0]
    if (new RegExp(`\\b${escapeRegExp(last)}\\b`).test(normalized)) return player
  }
  return null
}

function ballsLeft(m: MatchRow): number {
  return Math.max(0, m.overs_per_innings * 6 - m.legal_balls)
}

function buildChaseLine(m: MatchRow): string | null {
  if (m.innings !== 2 || m.target == null) return null
  const need = Math.max(0, m.target - m.runs)
  const left = ballsLeft(m)
  return `${battingTeamName(m)} need ${need} run${need === 1 ? '' : 's'} from ${left} ball${left === 1 ? '' : 's'} to beat ${m.target - 1}`
}

export async function localAnswer(matchId: string, rawQuestion: string): Promise<LocalAnswer> {
  const question = rawQuestion.trim()
  const q = question.toLowerCase()
  const m = await getMatchRow(matchId)
  if (!m) return { answer: REFUSAL, supported: false }

  const player = findPlayerInQuestion(question)
  if (player) {
    const stats = await getPlayerStats(matchId, m.cycle, player.name)
    if (!stats) {
      return {
        answer: `No runs or wickets are recorded for ${player.name} (${teamShort(player.team)}) in the current match data yet.`,
        supported: true,
      }
    }
    const parts: string[] = []
    if (stats.batting) {
      const b = stats.batting
      parts.push(
        `${stats.name} (${teamShort(stats.team)}) has ${b.runs} run${b.runs === 1 ? '' : 's'} from ${b.balls} ball${b.balls === 1 ? '' : 's'} at a strike rate of ${b.strikeRate}${b.outs > 0 ? `, dismissed ${b.dismissal ?? 'out'}` : ', not out'}.`,
      )
    }
    if (stats.bowling) {
      const b = stats.bowling
      parts.push(
        `With the ball: ${b.wickets} wicket${b.wickets === 1 ? '' : 's'} for ${b.runs} runs from ${b.overs} overs (economy ${b.economy}).`,
      )
    }
    return { answer: parts.join(' '), supported: true }
  }

  if (/\b(top|highest|leading|most)\b[\s\w]{0,20}\b(scorer|scores?|run|runs|batter|batsman)\b/.test(q) || /who.*(scored|has|hit).*(most|highest)/.test(q)) {
    const limitMatch = q.match(/\btop\s+(\d+)\b/)
    const limit = limitMatch ? Math.min(5, Number(limitMatch[1])) : 1
    const scorers = await getTopScorers(matchId, m.cycle, limit)
    if (scorers.length === 0) return { answer: 'No runs have been scored in this match yet.', supported: true }
    if (limit === 1) {
      const top = scorers[0]
      return {
        answer: `${top.name} (${teamShort(top.team)}) is the top scorer with ${top.runs} runs from ${top.balls} balls at a strike rate of ${top.strikeRate}.`,
        supported: true,
      }
    }
    const list = scorers.map((s, i) => `${i + 1}. ${s.name} (${teamShort(s.team)}) ${s.runs} runs from ${s.balls} balls`).join('; ')
    return { answer: `Top scorers: ${list}.`, supported: true }
  }

  if (/\b(best|top|leading|most)\b[\s\w]{0,20}\b(bowler|bowling|wicket|wickets)\b/.test(q) || /who.*(took|has|claimed).*(most\s+)?wickets/.test(q)) {
    const limitMatch = q.match(/\btop\s+(\d+)\b/)
    const limit = limitMatch ? Math.min(5, Number(limitMatch[1])) : 1
    const bowlers = await getTopBowlers(matchId, m.cycle, limit)
    if (bowlers.length === 0) return { answer: 'No balls have been bowled in this match yet.', supported: true }
    if (limit === 1) {
      const top = bowlers[0]
      return {
        answer: `${top.name} (${teamShort(top.team)}) leads the bowlers with ${top.wickets} wicket${top.wickets === 1 ? '' : 's'} for ${top.runs} runs from ${top.overs} overs.`,
        supported: true,
      }
    }
    const list = bowlers
      .map((b, i) => `${i + 1}. ${b.name} (${teamShort(b.team)}) ${b.wickets}/${b.runs} from ${b.overs} overs`)
      .join('; ')
    return { answer: `Leading bowlers: ${list}.`, supported: true }
  }

  if (/\bleaderboard\b|\btop fan\b|\btop caller\b|\bcrowd call\b|\bprediction (points|leader)\b/.test(q)) {
    const board = await getLeaderboard(matchId, 3)
    if (board.length === 0) return { answer: 'No crowd calls have been scored for this match yet.', supported: true }
    const list = board
      .map((entry) => `${entry.rank}. ${entry.name} — ${entry.points} points (${entry.exactHits} correct)`)
      .join('; ')
    return { answer: `Crowd-call leaderboard: ${list}.`, supported: true }
  }

  if (/\b(sixes|six|fours|four|boundar)/.test(q) && /\b(most|top|leading|hit|hitting|leader|how many)\b/.test(q)) {
    const wantSixes = /six/.test(q)
    const wantFours = /four/.test(q)
    const kind: 'fours' | 'sixes' = wantSixes && !wantFours ? 'sixes' : wantFours && !wantSixes ? 'fours' : /six/.test(q) ? 'sixes' : 'fours'
    const leaders = await getBoundaryLeaders(matchId, m.cycle, kind, 3)
    if (leaders.length === 0) return { answer: `No ${kind === 'fours' ? 'fours' : 'sixes'} have been hit in this match yet.`, supported: true }
    const top = leaders[0]
    return {
      answer: `${top.name} (${teamShort(top.team)}) leads the ${kind === 'fours' ? 'fours' : 'sixes'} count with ${top.count} ${kind === 'fours' ? 'four' : 'six'}${top.count === 1 ? '' : 'es'} in this match.`,
      supported: true,
    }
  }

  if (/\b(last|latest|recent)\s+ball\b|\bwhat happened\b/.test(q)) {
    const recent = await getRecentBalls(matchId, 1)
    if (recent.length === 0) return { answer: 'No balls have been bowled yet.', supported: true }
    const b = recent[0]
    const what = b.is_wicket
      ? `${b.batter} was out ${b.wicket_type ?? 'bowled'} to ${b.bowler}`
      : b.extra_type === 'wide'
        ? `${b.bowler} bowled a wide to ${b.batter}`
        : b.extra_type === 'noball'
          ? `${b.bowler} bowled a no ball to ${b.batter}`
          : `${b.batter} scored ${b.runs_bat} off ${b.bowler}`
    return {
      answer: `At ${b.label}, ${what}. ${b.score_runs}/${b.score_wickets} after ${oversText(b.score_legal_balls)} overs.`,
      supported: true,
    }
  }

  if (/\bover\b/.test(q) && /\b(last|previous|recent|how many|runs|score)\b/.test(q)) {
    let over: number | null = null
    let label = ''
    const numbered = q.match(/\bover\s+(\d+)\b/)
    if (numbered) {
      over = Number(numbered[1]) - 1
      label = `Over ${Number(numbered[1])}`
    } else {
      if (m.over_deliveries > 0) {
        over = m.over
        label = `Over ${m.over + 1} (in progress)`
      } else if (m.over > 0) {
        over = m.over - 1
        label = `Over ${m.over}`
      }
    }
    if (over != null && over >= 0 && over < m.overs_per_innings) {
      const facts = await getOverFacts(matchId, m.cycle, m.innings, over)
      if (facts.balls > 0) {
        return {
          answer: `${label} of ${battingTeamName(m)}'s innings ${over === m.over && m.over_deliveries > 0 ? 'has so far produced' : 'produced'} ${facts.runs} runs from ${facts.balls} deliveries (${facts.legal_balls} legal balls).`,
          supported: true,
        }
      }
    }
    return { answer: 'No completed over data is available for this innings yet.', supported: true }
  }

  if (/\b(run rate|required rate|asking rate|target|need|chase|chasing)\b/.test(q)) {
    const chase = buildChaseLine(m)
    const crr = round2(runRate(m.runs, m.legal_balls))
    const rrr = requiredRate(m.runs, m.legal_balls, m.target, m.overs_per_innings)
    if (m.innings === 2 && chase) {
      return {
        answer: `${battingTeamName(m)} are ${m.runs}/${m.wickets} after ${oversText(m.legal_balls)} overs, chasing ${m.target}. ${chase}; the required run rate is ${rrr == null ? 'not available' : rrr.toFixed(2)} and the current run rate is ${crr.toFixed(2)}.`,
        supported: true,
      }
    }
    return {
      answer: `${battingTeamName(m)} are ${m.runs}/${m.wickets} after ${oversText(m.legal_balls)} overs at a run rate of ${crr.toFixed(2)}. No target is set yet in the first innings.`,
      supported: true,
    }
  }

  if (/\bpartnership\b/.test(q)) {
    const p = await getPartnership(matchId, m.cycle, m.innings)
    const batters = p.batters.length > 0 ? ` between ${p.batters.join(' and ')}` : ''
    return {
      answer: `The current partnership for ${battingTeamName(m)} is ${p.runs} run${p.runs === 1 ? '' : 's'} from ${p.balls} ball${p.balls === 1 ? '' : 's'}${batters}.`,
      supported: true,
    }
  }

  if (/\b(fall of wickets|wickets|out|dismissal)\b/.test(q)) {
    const fow = await getFallOfWickets(matchId, m.cycle, m.innings)
    if (fow.length === 0) {
      return { answer: `${battingTeamName(m)} have not lost a wicket yet in this innings (${m.runs}/${m.wickets}).`, supported: true }
    }
    const list = fow
      .map((w) => `${w.batter} ${w.wicket_type ?? 'out'} (${w.bowler}) at ${w.score}/${w.wickets} in ${w.label}`)
      .join('; ')
    return {
      answer: `${battingTeamName(m)} are ${m.runs}/${m.wickets}. Fall of wickets: ${list}.`,
      supported: true,
    }
  }

  if (/\b(who won|winner|result|last match|previous match|final result)\b/.test(q)) {
    if (m.last_result) {
      return { answer: `Last completed result: ${m.last_result}. A new cycle is now underway with ${battingTeamName(m)} batting.`, supported: true }
    }
    return { answer: 'No team has completed a win in the stored match data yet; the current cycle is still in progress.', supported: true }
  }

  if (/\b(who is batting|who's batting|on strike|striker|non-striker|non striker|batting right now)\b/.test(q)) {
    return {
      answer: `${m.striker} is on strike with ${m.non_striker} at the other end for ${battingTeamName(m)}, facing ${teamShort(bowlingTeamName(m))}'s bowler. They are ${m.runs}/${m.wickets} after ${oversText(m.legal_balls)} overs.`,
      supported: true,
    }
  }

  if (/\bextras?\b/.test(q)) {
    return { answer: `${battingTeamName(m)} have ${m.extras} extra${m.extras === 1 ? '' : 's'} in this innings.`, supported: true }
  }

  if (
    /\b(score|scorecard|match situation|how is the match|how.*going|current status|status|who is winning|who's winning|how many runs)\b/.test(q) ||
    q === 'score'
  ) {
    const chase = buildChaseLine(m)
    const striker = m.striker ? ` ${m.striker} is on strike${m.non_striker ? ` with ${m.non_striker}` : ''} against ${teamShort(bowlingTeamName(m))}.` : ''
    return {
      answer: `${battingTeamName(m)} are ${m.runs}/${m.wickets} after ${oversText(m.legal_balls)} overs against ${bowlingTeamName(m)}.${chase ? ` ${chase}.` : ''}${striker}`,
      supported: true,
    }
  }

  return { answer: REFUSAL, supported: false }
}

export function lastBallDescription(input: CommentaryInput): string {
  const parts = [`At ${input.label}, ${input.batter} against ${input.bowler}`]
  if (input.isWicket) parts.push(`was out ${input.wicketType ?? 'bowled'}`)
  else if (input.extraType) parts.push(`saw a ${input.extraType}`)
  else parts.push(`scored ${input.runsBat}`)
  return `${parts.join(' ')}. ${input.score.runs}/${input.score.wickets} after ${input.score.overs} overs.`
}
