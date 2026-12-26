const BUCKETS = ['0-5', '6-10', '11+'] as const
export type Bucket = (typeof BUCKETS)[number]

export const WICKET_TYPES = ['bowled', 'caught', 'lbw', 'stumped', 'run out'] as const
export type WicketType = (typeof WICKET_TYPES)[number]

export type Outcome =
  | { kind: 'runs'; runsBat: number }
  | { kind: 'wide'; runsBat: 0 }
  | { kind: 'noball'; runsBat: number }
  | { kind: 'wicket'; runsBat: 0; wicketType: WicketType }

export type UpcomingOver = {
  innings: number
  over: number
  label: string
}

export function oversText(legalBalls: number): string {
  const safe = Math.max(0, Math.floor(legalBalls))
  return `${Math.floor(safe / 6)}.${safe % 6}`
}

export function runRate(runs: number, legalBalls: number): number {
  if (legalBalls <= 0) return 0
  return (runs * 6) / legalBalls
}

export function requiredRate(
  runs: number,
  legalBalls: number,
  target: number | null,
  oversPerInnings: number,
): number | null {
  if (target == null) return null
  const ballsLeft = oversPerInnings * 6 - legalBalls
  if (ballsLeft <= 0) return null
  return Math.max(0, (target - runs) / ballsLeft) * 6
}

export function bucketForRuns(overRuns: number): Bucket {
  if (overRuns <= 5) return '0-5'
  if (overRuns <= 10) return '6-10'
  return '11+'
}

export function formatBallLabel(over: number, ballInOver: number, extraType: string | null): string {
  const base = `${over}.${ballInOver}`
  if (extraType === 'wide') return `${base}wd`
  if (extraType === 'noball') return `${base}nb`
  return base
}

export function computeUpcomingOver(match: {
  innings: number
  over: number
  over_deliveries: number
  overs_per_innings: number
}): UpcomingOver | null {
  const over = match.over_deliveries === 0 ? match.over : match.over + 1
  if (over >= match.overs_per_innings) return null
  return { innings: match.innings, over, label: `Over ${over + 1}` }
}

export function computeResult(
  teamA: string,
  teamB: string,
  target: number | null,
  runs: number,
  wickets: number,
  wicketsPerInnings: number,
): string {
  const targetValue = target ?? runs
  if (runs >= targetValue) {
    const wicketsLeft = Math.max(0, wicketsPerInnings - wickets)
    return `${teamB} won by ${wicketsLeft} ${wicketsLeft === 1 ? 'wicket' : 'wickets'}`
  }
  if (targetValue - 1 === runs) return 'Match tied'
  return `${teamA} won by ${targetValue - 1 - runs} runs`
}

const OUTCOME_TABLE: Array<{ kind: Outcome['kind']; weight: number }> = [
  { kind: 'wicket', weight: 0.058 },
  { kind: 'wide', weight: 0.032 },
  { kind: 'noball', weight: 0.012 },
  { kind: 'runs', weight: 0.898 },
]

const RUNS_TABLE: Array<{ runs: number; weight: number }> = [
  { runs: 0, weight: 0.305 },
  { runs: 1, weight: 0.285 },
  { runs: 2, weight: 0.115 },
  { runs: 3, weight: 0.015 },
  { runs: 4, weight: 0.135 },
  { runs: 6, weight: 0.075 },
]

const NOBALL_RUNS_TABLE: Array<{ runs: number; weight: number }> = [
  { runs: 0, weight: 0.35 },
  { runs: 1, weight: 0.35 },
  { runs: 2, weight: 0.1 },
  { runs: 4, weight: 0.12 },
  { runs: 6, weight: 0.08 },
]

const WICKET_TABLE: Array<{ type: WicketType; weight: number }> = [
  { type: 'bowled', weight: 0.34 },
  { type: 'caught', weight: 0.4 },
  { type: 'lbw', weight: 0.14 },
  { type: 'stumped', weight: 0.06 },
  { type: 'run out', weight: 0.06 },
]

function pickWeighted<T extends { weight: number }>(table: T[], rng: () => number): T {
  const total = table.reduce((sum, item) => sum + item.weight, 0)
  let roll = rng() * total
  for (const item of table) {
    roll -= item.weight
    if (roll <= 0) return item
  }
  return table[table.length - 1]
}

export function rollOutcome(rng: () => number = Math.random): Outcome {
  // The 0.058 + 0.032 + 0.012 + 0.898 weights sum to exactly 1.
  const kind = pickWeighted(OUTCOME_TABLE, rng).kind
  if (kind === 'wicket') return { kind: 'wicket', runsBat: 0, wicketType: pickWeighted(WICKET_TABLE, rng).type }
  if (kind === 'wide') return { kind: 'wide', runsBat: 0 }
  if (kind === 'noball') return { kind: 'noball', runsBat: pickWeighted(NOBALL_RUNS_TABLE, rng).runs }
  return { kind: 'runs', runsBat: pickWeighted(RUNS_TABLE, rng).runs }
}

export type CommentaryInput = {
  seq: number
  label: string
  over: number
  legal: boolean
  extraType: string | null
  runsBat: number
  totalRuns: number
  isWicket: boolean
  wicketType: string | null
  batter: string
  bowler: string
  score: { runs: number; wickets: number; legalBalls: number; overs: string; target: number | null }
}

function pickLine(lines: string[], seed: number): string {
  return lines[Math.abs(seed) % lines.length]
}

export function fallbackCommentary(b: CommentaryInput): string {
  const score = `${b.score.runs}/${b.score.wickets}`
  const seed = b.seq || 1
  if (b.isWicket) {
    return pickLine(
      [
        `${b.label} — ${b.bowler} strikes! ${b.batter} is out ${b.wicketType ?? 'bowled'}, and the score is ${score}.`,
        `${b.label} — Wicket for ${b.bowler}, ${b.batter} departs ${b.wicketType ?? 'bowled'}. ${score} on the board.`,
      ],
      seed,
    )
  }
  if (b.extraType === 'wide') {
    return `${b.label} — ${b.bowler} drifts wide, an extra run. Score ${score}.`
  }
  if (b.extraType === 'noball') {
    return `${b.label} — No ball from ${b.bowler}${b.runsBat > 0 ? `, plus ${b.runsBat} off the bat` : ''}. Score ${score}.`
  }
  if (b.runsBat === 6) {
    return pickLine(
      [
        `${b.label} — ${b.batter} launches ${b.bowler} for SIX! Score ${score}.`,
        `${b.label} — SIX! ${b.batter} clears the rope off ${b.bowler}. ${score}.`,
      ],
      seed,
    )
  }
  if (b.runsBat === 4) {
    return pickLine(
      [
        `${b.label} — FOUR! ${b.batter} finds the fence off ${b.bowler}. Score ${score}.`,
        `${b.label} — Cracked away by ${b.batter} for four off ${b.bowler}. ${score}.`,
      ],
      seed,
    )
  }
  if (b.runsBat === 0) {
    return pickLine(
      [
        `${b.label} — Dot ball, ${b.bowler} keeps ${b.batter} quiet. Score ${score}.`,
        `${b.label} — No run for ${b.batter} off ${b.bowler}. ${score}.`,
      ],
      seed,
    )
  }
  if (b.runsBat === 3) {
    return `${b.label} — Three runs for ${b.batter} off ${b.bowler}. Score ${score}.`
  }
  if (b.runsBat === 2) {
    return `${b.label} — ${b.batter} takes two off ${b.bowler}. Score ${score}.`
  }
  return `${b.label} — ${b.batter} takes a single off ${b.bowler}. Score ${score}.`
}

export function outcomeSummary(input: {
  legal: boolean
  extraType: string | null
  runsBat: number
  totalRuns: number
  isWicket: boolean
  wicketType: string | null
}): string {
  if (input.isWicket) return `wicket (${input.wicketType ?? 'out'})`
  if (input.extraType === 'wide') return 'wide, 1 run'
  if (input.extraType === 'noball') return `no ball, ${input.totalRuns} run${input.totalRuns === 1 ? '' : 's'}`
  if (input.totalRuns === 0) return 'dot ball'
  return `${input.totalRuns} run${input.totalRuns === 1 ? '' : 's'}`
}
