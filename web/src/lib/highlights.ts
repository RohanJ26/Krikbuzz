import type { Ball } from '../types'

export type HighlightKind = 'four' | 'six' | 'wicket' | 'fifty' | 'hundred' | 'other'
export type HighlightFilter = 'all' | 'fours' | 'sixes' | 'wickets' | 'fifties' | 'hundreds' | 'others'

export type Highlight = {
  id: string
  kind: HighlightKind
  seq: number
  innings: number
  label: string
  lead: string
  headline: string
  tail: string | null
  badge: string
}

export const HIGHLIGHT_FILTERS: Array<{ id: HighlightFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'fours', label: 'Fours' },
  { id: 'sixes', label: 'Sixes' },
  { id: 'wickets', label: 'Wickets' },
  { id: 'fifties', label: 'Fifties' },
  { id: 'hundreds', label: 'Hundreds' },
  { id: 'others', label: 'Others' },
]

export function highlightMatches(highlight: Highlight, filter: HighlightFilter): boolean {
  if (filter === 'all') return true
  if (filter === 'fours') return highlight.kind === 'four'
  if (filter === 'sixes') return highlight.kind === 'six'
  if (filter === 'wickets') return highlight.kind === 'wicket'
  if (filter === 'fifties') return highlight.kind === 'fifty'
  if (filter === 'hundreds') return highlight.kind === 'hundred'
  return highlight.kind === 'other'
}

type BatterTally = { runs: number; balls: number; fours: number; sixes: number }

function capitalise(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1)
}

export function buildHighlights(
  balls: Ball[],
  cycle: number,
  teams: { first: string; second: string },
): Highlight[] {
  const ordered = balls
    .filter((ball) => ball.cycle === cycle)
    .sort((a, b) => a.seq - b.seq)

  const batters = new Map<string, BatterTally>()
  const milestones = new Map<string, Set<number>>()
  const highlights: Highlight[] = []

  for (const ball of ordered) {
    const key = `${ball.innings}:${ball.batter}`
    const tally = batters.get(key) ?? { runs: 0, balls: 0, fours: 0, sixes: 0 }
    const previousRuns = tally.runs
    if (ball.legal || ball.extraType === 'noball') tally.balls += 1
    const isFour = ball.runsBat === 4 && ball.extraType !== 'wide' && !ball.isWicket
    const isSix = ball.runsBat === 6 && ball.extraType !== 'wide' && !ball.isWicket
    tally.runs += ball.runsBat
    if (isFour) tally.fours += 1
    if (isSix) tally.sixes += 1
    batters.set(key, tally)

    const lead = `${ball.bowler} to ${ball.batter},`
    const base = {
      seq: ball.seq,
      innings: ball.innings,
      label: ball.label,
    }

    if (ball.isWicket) {
      const how = ball.wicketType ?? 'out'
      highlights.push({
        ...base,
        id: `${ball.seq}-wicket`,
        kind: 'wicket',
        lead,
        headline: how === 'run out' ? 'run out!!' : `out ${capitalise(how)}!!`,
        tail: `${ball.batter} ${tally.runs}(${tally.balls}) [${tally.fours}×4, ${tally.sixes}×6]`,
        badge: 'W',
      })
    } else if (isSix) {
      highlights.push({
        ...base,
        id: `${ball.seq}-six`,
        kind: 'six',
        lead,
        headline: 'SIX',
        tail: null,
        badge: '6',
      })
    } else if (isFour) {
      highlights.push({
        ...base,
        id: `${ball.seq}-four`,
        kind: 'four',
        lead,
        headline: 'FOUR',
        tail: null,
        badge: '4',
      })
    }

    if (previousRuns < 100 && tally.runs >= 100) {
      highlights.push({
        ...base,
        id: `${ball.seq}-hundred`,
        kind: 'hundred',
        lead: `${ball.batter} brings up`,
        headline: 'HUNDRED',
        tail: `off ${tally.balls} balls`,
        badge: '100',
      })
    } else if (previousRuns < 50 && tally.runs >= 50) {
      highlights.push({
        ...base,
        id: `${ball.seq}-fifty`,
        kind: 'fifty',
        lead: `${ball.batter} brings up`,
        headline: 'FIFTY',
        tail: `off ${tally.balls} balls`,
        badge: '50',
      })
    }

    const inningsKey = String(ball.innings)
    const reached = milestones.get(inningsKey) ?? new Set<number>()
    for (const milestone of [50, 100]) {
      if (ball.score.runs >= milestone && !reached.has(milestone)) {
        reached.add(milestone)
        highlights.push({
          ...base,
          id: `${ball.seq}-team-${milestone}`,
          kind: 'other',
          lead: `${ball.innings === 1 ? teams.first : teams.second} bring up`,
          headline: `${milestone} runs`,
          tail: `for ${ball.score.wickets} in ${ball.score.overs} overs`,
          badge: String(milestone),
        })
      }
    }
    milestones.set(inningsKey, reached)
  }

  return highlights.reverse()
}

export type OverGroup = {
  key: string
  innings: number
  over: number
  runs: number
  wickets: number
  balls: Ball[]
  complete: boolean
}

export function groupOversForGame(balls: Ball[], cycle: number): OverGroup[] {
  const groups = new Map<string, OverGroup>()
  for (const ball of balls) {
    if (ball.cycle !== cycle) continue
    const key = `${ball.innings}:${ball.over}`
    const group = groups.get(key) ?? {
      key,
      innings: ball.innings,
      over: ball.over,
      runs: 0,
      wickets: 0,
      balls: [],
      complete: false,
    }
    group.runs += ball.totalRuns
    if (ball.isWicket) group.wickets += 1
    group.balls.push(ball)
    groups.set(key, group)
  }
  const list = Array.from(groups.values())
  for (const group of list) {
    group.balls.sort((a, b) => a.seq - b.seq)
    group.complete = group.balls.filter((ball) => ball.legal).length >= 6
  }
  return list.sort((a, b) => b.innings - a.innings || b.over - a.over)
}
