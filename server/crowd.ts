import { bucketForRuns } from './cricket.js'
import { first, query, type DbClient } from './db.js'
import { getLeaderboard } from './facts.js'
import type { MatchRow } from './types.js'

export const CORRECT_POINTS = 10
export const CLOSE_POINTS = 3

export const SPOTLIGHT_KINDS = ['over-runs', 'boundary', 'wicket', 'six', 'extra', 'dot-balls'] as const
export type SpotlightKind = (typeof SPOTLIGHT_KINDS)[number]
export type QuestionKind = 'winner' | SpotlightKind

export type QuestionOption = { id: string; label: string; hint?: string }

export type QuestionRow = {
  id: number
  match_id: string
  cycle: number
  innings: number
  over: number
  kind: QuestionKind
  question: string
  options: QuestionOption[] | string
  status: 'open' | 'closed'
  correct_option: string | null
  result_label: string | null
  created_at: Date | string
  closed_at: Date | string | null
}

export type CallRow = {
  question_id: number
  user_id: string
  option_id: string
  points: number | null
  scored_at: Date | string | null
}

export type OverBall = {
  runs_bat: number
  total_runs: number
  extra_type: string | null
  is_wicket: boolean
}

export type Resolution = {
  correctOption: string | null
  resultLabel: string
  partialOptions: string[]
}

export type ResolvedQuestion = {
  id: number
  kind: QuestionKind
  question: string
  correctOption: string | null
  resultLabel: string
  scoredCalls: number
}

export type CrowdOptionView = {
  id: string
  label: string
  hint: string | null
  votes: number
  pct: number
  isCorrect: boolean | null
}

export type CrowdQuestionView = {
  id: number
  kind: QuestionKind
  cycle: number
  innings: number
  over: number | null
  question: string
  status: 'open' | 'closed'
  options: CrowdOptionView[]
  totalCalls: number
  myCall: string | null
  myPoints: number | null
  myScored: boolean
  correctOption: string | null
  resultLabel: string | null
}

export type FanStanding = {
  rank: number
  points: number
  callsScored: number
  exactHits: number
  closeHits: number
}

export type CrowdView = {
  matchId: string
  cycle: number
  innings: number
  over: number
  scoring: { correct: number; close: number }
  spotlight: CrowdQuestionView
  winner: CrowdQuestionView | null
  recent: CrowdQuestionView[]
  me: FanStanding | null
}

const ADJACENT_OPTIONS: Record<string, string[]> = {
  '0-5': ['6-10'],
  '6-10': ['0-5', '11+'],
  '11+': ['6-10'],
  '0-1': ['2-3'],
  '2-3': ['0-1', '4+'],
  '4+': ['2-3'],
}

const KIND_LABELS: Record<QuestionKind, string> = {
  winner: 'Game winner',
  'over-runs': 'Over runs',
  boundary: 'Boundary',
  wicket: 'Wicket',
  six: 'Six',
  extra: 'Extra',
  'dot-balls': 'Dot balls',
}

export function kindLabel(kind: QuestionKind): string {
  return KIND_LABELS[kind]
}

/**
 * Picks the over's question type. The offset shifts every innings and game so
 * consecutive overs never repeat a question and each game cycles the whole
 * bank (six kinds across a five-over innings).
 */
export function spotlightKindFor(cycle: number, innings: number, over: number): SpotlightKind {
  const index = (((over + innings * 2 + cycle * 5) % SPOTLIGHT_KINDS.length) + SPOTLIGHT_KINDS.length) % SPOTLIGHT_KINDS.length
  return SPOTLIGHT_KINDS[index]
}

export function parseQuestionOptions(row: Pick<QuestionRow, 'options'>): QuestionOption[] {
  if (Array.isArray(row.options)) return row.options
  try {
    const parsed = JSON.parse(row.options) as unknown
    if (Array.isArray(parsed)) return parsed as QuestionOption[]
  } catch {
    // Fall through to an empty list; routes reject unknown options.
  }
  return []
}

export function overSeed(over: number, kind: SpotlightKind) {
  const n = over + 1
  switch (kind) {
    case 'over-runs':
      return {
        question: `How many runs will Over ${n} produce?`,
        options: [
          { id: '0-5', label: '0–5', hint: 'Tight over' },
          { id: '6-10', label: '6–10', hint: 'Steady' },
          { id: '11+', label: '11+', hint: 'Run fest' },
        ],
      }
    case 'boundary':
      return {
        question: `Will Over ${n} include a boundary?`,
        options: [
          { id: 'yes', label: 'Yes', hint: 'A four or six' },
          { id: 'no', label: 'No', hint: 'No boundary' },
        ],
      }
    case 'wicket':
      return {
        question: `Will a wicket fall in Over ${n}?`,
        options: [
          { id: 'yes', label: 'Yes', hint: 'At least one wicket' },
          { id: 'no', label: 'No', hint: 'All survive' },
        ],
      }
    case 'six':
      return {
        question: `Will Over ${n} produce a six?`,
        options: [
          { id: 'yes', label: 'Yes', hint: 'Ball clears the rope' },
          { id: 'no', label: 'No', hint: 'No sixes' },
        ],
      }
    case 'extra':
      return {
        question: `Will Over ${n} have a wide or no-ball?`,
        options: [
          { id: 'yes', label: 'Yes', hint: 'An extra is bowled' },
          { id: 'no', label: 'No', hint: 'All legal' },
        ],
      }
    case 'dot-balls':
      return {
        question: `How many dot balls in Over ${n}?`,
        options: [
          { id: '0-1', label: '0–1', hint: 'Batters rotate' },
          { id: '2-3', label: '2–3', hint: 'Mixed over' },
          { id: '4+', label: '4+', hint: 'Pressure builds' },
        ],
      }
  }
}

export function winnerSeed(cycle: number, teamA: string, teamB: string) {
  return {
    question: `Who wins Game ${cycle}?`,
    options: [
      { id: 'a', label: teamA },
      { id: 'tie', label: 'Tie' },
      { id: 'b', label: teamB },
    ],
  }
}

export function winnerOptionFromResult(teamA: string, teamB: string, result: string | null): string | null {
  if (!result) return null
  if (/^match tied/i.test(result)) return 'tie'
  if (result.startsWith(`${teamA} won`)) return 'a'
  if (result.startsWith(`${teamB} won`)) return 'b'
  return null
}

function dotBallBucket(dots: number): string {
  if (dots <= 1) return '0-1'
  if (dots <= 3) return '2-3'
  return '4+'
}

/** Pure resolver: reads only stored ball facts for the over being settled. */
export function resolveOverCall(kind: SpotlightKind, balls: OverBall[], overRuns: number, over: number): Resolution {
  const n = over + 1
  const hasBoundary = balls.some((ball) => ball.runs_bat >= 4)
  const hasWicket = balls.some((ball) => ball.is_wicket)
  const hasSix = balls.some((ball) => ball.runs_bat === 6)
  const hasExtra = balls.some((ball) => ball.extra_type != null)

  const yesNo = (value: boolean, yesLabel: string, noLabel: string): Resolution => {
    const correctOption = value ? 'yes' : 'no'
    return { correctOption, resultLabel: value ? yesLabel : noLabel, partialOptions: [] }
  }

  switch (kind) {
    case 'over-runs': {
      const correctOption = bucketForRuns(overRuns)
      return {
        correctOption,
        resultLabel: `${overRuns} run${overRuns === 1 ? '' : 's'} in Over ${n}`,
        partialOptions: ADJACENT_OPTIONS[correctOption] ?? [],
      }
    }
    case 'boundary':
      return yesNo(hasBoundary, `Boundary in Over ${n}`, `No boundary in Over ${n}`)
    case 'wicket':
      return yesNo(hasWicket, `Wicket in Over ${n}`, `No wicket in Over ${n}`)
    case 'six':
      return yesNo(hasSix, `Six in Over ${n}`, `No six in Over ${n}`)
    case 'extra':
      return yesNo(hasExtra, `Extra in Over ${n}`, `No extras in Over ${n}`)
    case 'dot-balls': {
      const dots = balls.filter((ball) => ball.total_runs === 0).length
      const correctOption = dotBallBucket(dots)
      return {
        correctOption,
        resultLabel: `${dots} dot ball${dots === 1 ? '' : 's'} in Over ${n}`,
        partialOptions: ADJACENT_OPTIONS[correctOption] ?? [],
      }
    }
  }
}

/** Points a single pick earns once the answer is known. */
export function pointsForPick(pick: string, resolution: Resolution): number {
  if (resolution.correctOption == null) return 0
  if (pick === resolution.correctOption) return CORRECT_POINTS
  if (resolution.partialOptions.includes(pick)) return CLOSE_POINTS
  return 0
}

async function insertQuestion(
  matchId: string,
  cycle: number,
  innings: number,
  over: number,
  kind: QuestionKind,
  seed: { question: string; options: QuestionOption[] },
  client?: DbClient,
): Promise<void> {
  await query(
    `INSERT INTO crowd_questions (match_id, cycle, innings, over, kind, question, options)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)
     ON CONFLICT DO NOTHING`,
    [matchId, cycle, innings, over, kind, seed.question, JSON.stringify(seed.options)],
    client,
  )
}

/** Makes sure the current game's winner question and the live over's question exist. */
export async function ensureQuestions(m: MatchRow, client?: DbClient): Promise<void> {
  const kind = spotlightKindFor(m.cycle, m.innings, m.over)
  const winner = winnerSeed(m.cycle, m.team_a, m.team_b)
  const over = overSeed(m.over, kind)
  await query(
    `INSERT INTO crowd_questions (match_id, cycle, innings, over, kind, question, options)
     VALUES ($1, $2, 0, 0, 'winner', $3, $4::jsonb),
            ($1, $2, $5, $6, $7, $8, $9::jsonb)
     ON CONFLICT DO NOTHING`,
    [
      m.id,
      m.cycle,
      winner.question,
      JSON.stringify(winner.options),
      m.innings,
      m.over,
      kind,
      over.question,
      JSON.stringify(over.options),
    ],
    client,
  )
}

export async function loadOverBalls(
  matchId: string,
  cycle: number,
  innings: number,
  over: number,
  client?: DbClient,
): Promise<OverBall[]> {
  return query<OverBall>(
    `SELECT runs_bat, total_runs, extra_type, is_wicket
     FROM balls
     WHERE match_id = $1 AND cycle = $2 AND innings = $3 AND over = $4
     ORDER BY seq ASC`,
    [matchId, cycle, innings, over],
    client,
  )
}

async function finalizeQuestion(
  question: QuestionRow,
  resolution: Resolution,
  client?: DbClient,
): Promise<number> {
  // One round trip: close the question and score its calls atomically.
  const scored = await query<{ user_id: string }>(
    `WITH settled AS (
       UPDATE crowd_questions
       SET status = 'closed', closed_at = now(), correct_option = $2, result_label = $3
       WHERE id = $1
       RETURNING id
     )
     UPDATE crowd_calls
     SET points = CASE
           WHEN option_id = $2 THEN $4
           WHEN option_id = ANY($5::text[]) THEN $6
           ELSE 0
         END,
         scored_at = now()
     WHERE question_id = (SELECT id FROM settled) AND scored_at IS NULL
     RETURNING user_id`,
    [question.id, resolution.correctOption, resolution.resultLabel, CORRECT_POINTS, resolution.partialOptions, CLOSE_POINTS],
    client,
  )
  return scored.length
}

async function settleQuestion(question: QuestionRow, resolution: Resolution, client?: DbClient): Promise<ResolvedQuestion> {
  const scoredCalls = await finalizeQuestion(question, resolution, client)
  return {
    id: question.id,
    kind: question.kind,
    question: question.question,
    correctOption: resolution.correctOption,
    resultLabel: resolution.resultLabel,
    scoredCalls,
  }
}

/**
 * Settles every open question about the over that just finished. If no fan
 * opened the crowd panel during that over, the deterministic question is
 * created and settled anyway so recent results stay complete.
 */
export async function scoreOverQuestions(
  match: MatchRow,
  cycle: number,
  innings: number,
  over: number,
  balls: OverBall[],
  overRuns: number,
  client?: DbClient,
): Promise<ResolvedQuestion[]> {
  let rows = await query<QuestionRow>(
    `SELECT * FROM crowd_questions
     WHERE match_id = $1 AND cycle = $2 AND innings = $3 AND over = $4
       AND kind <> 'winner' AND status = 'open'
     ORDER BY id`,
    [match.id, cycle, innings, over],
    client,
  )
  if (rows.length === 0) {
    const kind = spotlightKindFor(cycle, innings, over)
    const seed = overSeed(over, kind)
    const inserted = await first<QuestionRow>(
      `INSERT INTO crowd_questions (match_id, cycle, innings, over, kind, question, options)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)
       ON CONFLICT DO NOTHING
       RETURNING *`,
      [match.id, cycle, innings, over, kind, seed.question, JSON.stringify(seed.options)],
      client,
    )
    rows = inserted
      ? [inserted]
      : await query<QuestionRow>(
          `SELECT * FROM crowd_questions
           WHERE match_id = $1 AND cycle = $2 AND innings = $3 AND over = $4
             AND kind <> 'winner' AND status = 'open'
           ORDER BY id`,
          [match.id, cycle, innings, over],
          client,
        )
  }
  const resolved: ResolvedQuestion[] = []
  for (const row of rows) {
    const resolution = resolveOverCall(row.kind as SpotlightKind, balls, overRuns, over)
    resolved.push(await settleQuestion(row, resolution, client))
  }
  return resolved
}

/** Settles the game-winner call for a finished game. */
export async function scoreWinnerQuestion(
  match: MatchRow,
  endedCycle: number,
  result: string | null,
  client?: DbClient,
): Promise<ResolvedQuestion[]> {
  await insertQuestion(match.id, endedCycle, 0, 0, 'winner', winnerSeed(endedCycle, match.team_a, match.team_b), client)
  const rows = await query<QuestionRow>(
    `SELECT * FROM crowd_questions
     WHERE match_id = $1 AND cycle = $2 AND kind = 'winner' AND status = 'open'
     ORDER BY id`,
    [match.id, endedCycle],
    client,
  )
  const resolved: ResolvedQuestion[] = []
  for (const row of rows) {
    const correctOption = winnerOptionFromResult(match.team_a, match.team_b, result)
    const winnerLabel = parseQuestionOptions(row).find((option) => option.id === correctOption)?.label
    const resolution: Resolution = {
      correctOption,
      resultLabel: correctOption === 'tie' ? 'Game tied' : winnerLabel ? `${winnerLabel} won` : 'Game finished',
      partialOptions: [],
    }
    resolved.push(await settleQuestion(row, resolution, client))
  }
  return resolved
}

function fallbackResultLabel(row: QuestionRow): string {
  const n = row.over + 1
  if (row.kind === 'boundary') {
    if (row.correct_option === 'yes') return `Boundary in Over ${n}`
    if (row.correct_option === 'no') return `No boundary in Over ${n}`
  }
  return 'Call settled'
}

/**
 * Closes any question whose moment has passed (for example after a restart or
 * a deploy that shipped mid-over) and scores its calls from stored balls.
 */
export async function resolveStaleQuestions(m: MatchRow, client?: DbClient): Promise<void> {
  const stale = await query<QuestionRow>(
    `SELECT * FROM crowd_questions
     WHERE match_id = $1 AND status = 'open' AND (
       (kind = 'winner' AND cycle < $2)
       OR (kind <> 'winner' AND (
         cycle < $2 OR (cycle = $2 AND (innings < $3 OR (innings = $3 AND over < $4)))
       ))
     )
     ORDER BY id`,
    [m.id, m.cycle, m.innings, m.over],
    client,
  )
  for (const row of stale) {
    if (row.kind === 'winner') {
      const correctOption = row.cycle === m.cycle - 1 ? winnerOptionFromResult(m.team_a, m.team_b, m.last_result) : null
      const winnerLabel = parseQuestionOptions(row).find((option) => option.id === correctOption)?.label
      await settleQuestion(
        row,
        {
          correctOption,
          resultLabel:
            correctOption === 'tie'
              ? 'Game tied'
              : winnerLabel
                ? `${winnerLabel} won`
                : row.cycle === m.cycle - 1
                  ? 'Game finished'
                  : 'Result unavailable',
          partialOptions: [],
        },
        client,
      )
      continue
    }
    const balls = await loadOverBalls(m.id, row.cycle, row.innings, row.over, client)
    const overRuns = balls.reduce((sum, ball) => sum + ball.total_runs, 0)
    await settleQuestion(row, resolveOverCall(row.kind as SpotlightKind, balls, overRuns, row.over), client)
  }
}

export function isQuestionActive(question: QuestionRow, m: MatchRow): boolean {
  if (question.kind === 'winner') return question.cycle === m.cycle
  return question.cycle === m.cycle && question.innings === m.innings && question.over === m.over
}

export async function getQuestionTally(questionId: number): Promise<{
  questionId: number
  counts: Record<string, number>
  totalCalls: number
}> {
  const rows = await query<{ option_id: string; calls: number }>(
    `SELECT option_id, COUNT(*)::int AS calls FROM crowd_calls WHERE question_id = $1 GROUP BY option_id`,
    [questionId],
  )
  const counts: Record<string, number> = {}
  let totalCalls = 0
  for (const row of rows) {
    counts[row.option_id] = row.calls
    totalCalls += row.calls
  }
  return { questionId, counts, totalCalls }
}

function countFor(counts: Map<string, number>, questionId: number, optionId: string): number {
  return counts.get(`${questionId}:${optionId}`) ?? 0
}

export function toQuestionView(
  row: QuestionRow,
  counts: Map<string, number>,
  myCall: CallRow | null,
): CrowdQuestionView {
  const options = parseQuestionOptions(row)
  const totalCalls = options.reduce((sum, option) => sum + countFor(counts, row.id, option.id), 0)
  return {
    id: row.id,
    kind: row.kind,
    cycle: row.cycle,
    innings: row.innings,
    over: row.kind === 'winner' ? null : row.over,
    question: row.question,
    status: row.status,
    options: options.map((option) => {
      const votes = countFor(counts, row.id, option.id)
      return {
        id: option.id,
        label: option.label,
        hint: option.hint ?? null,
        votes,
        pct: totalCalls > 0 ? Math.round((votes / totalCalls) * 100) : 0,
        isCorrect: row.status === 'closed' && row.correct_option != null ? row.correct_option === option.id : null,
      }
    }),
    totalCalls,
    myCall: myCall?.option_id ?? null,
    myPoints: row.status === 'closed' && myCall ? (myCall.points ?? 0) : null,
    myScored: Boolean(myCall?.scored_at),
    correctOption: row.status === 'closed' ? row.correct_option : null,
    resultLabel: row.status === 'closed' ? (row.result_label ?? fallbackResultLabel(row)) : null,
  }
}

export async function getQuestionViewForUser(
  match: MatchRow,
  row: QuestionRow,
  userId: string,
): Promise<CrowdQuestionView> {
  const [countRows, myRow] = await Promise.all([
    query<{ option_id: string; calls: number }>(
      `SELECT option_id, COUNT(*)::int AS calls FROM crowd_calls WHERE question_id = $1 GROUP BY option_id`,
      [row.id],
    ),
    first<CallRow>(
      `SELECT question_id, user_id, option_id, points, scored_at
       FROM crowd_calls WHERE question_id = $1 AND user_id = $2`,
      [row.id, userId],
    ),
  ])
  const counts = new Map<string, number>()
  for (const item of countRows) counts.set(`${row.id}:${item.option_id}`, item.calls)
  return toQuestionView(row, counts, myRow)
}

export async function buildCrowd(m: MatchRow, userId: string | null): Promise<CrowdView> {
  await ensureQuestions(m)
  await resolveStaleQuestions(m)

  const [winnerRows, spotlightRows, recentRows] = await Promise.all([
    query<QuestionRow>(
      `SELECT * FROM crowd_questions WHERE match_id = $1 AND cycle = $2 AND kind = 'winner' ORDER BY id LIMIT 1`,
      [m.id, m.cycle],
    ),
    query<QuestionRow>(
      `SELECT * FROM crowd_questions
       WHERE match_id = $1 AND cycle = $2 AND innings = $3 AND over = $4 AND kind <> 'winner'
       ORDER BY id LIMIT 1`,
      [m.id, m.cycle, m.innings, m.over],
    ),
    query<QuestionRow>(
      `SELECT * FROM crowd_questions
       WHERE match_id = $1 AND kind <> 'winner' AND status = 'closed'
         AND NOT (cycle = $2 AND innings = $3 AND over = $4)
       ORDER BY cycle DESC, innings DESC, over DESC, id DESC
       LIMIT 3`,
      [m.id, m.cycle, m.innings, m.over],
    ),
  ])

  const spotlightRow = spotlightRows[0]
  if (!spotlightRow) {
    throw new Error(`Crowd question missing for over ${m.over} of cycle ${m.cycle}`)
  }
  const rows = [...(winnerRows[0] ? [winnerRows[0]] : []), spotlightRow, ...recentRows]
  const ids = rows.map((row) => row.id)

  const [countRows, myRows] = await Promise.all([
    query<{ question_id: number; option_id: string; calls: number }>(
      `SELECT question_id, option_id, COUNT(*)::int AS calls
       FROM crowd_calls WHERE question_id = ANY($1::bigint[])
       GROUP BY question_id, option_id`,
      [ids],
    ),
    userId
      ? query<CallRow>(
          `SELECT question_id, user_id, option_id, points, scored_at
           FROM crowd_calls WHERE question_id = ANY($1::bigint[]) AND user_id = $2`,
          [ids, userId],
        )
      : Promise.resolve([] as CallRow[]),
  ])

  const counts = new Map<string, number>()
  for (const row of countRows) counts.set(`${row.question_id}:${row.option_id}`, row.calls)
  const mine = new Map<number, CallRow>()
  for (const row of myRows) mine.set(row.question_id, row)

  let me: FanStanding | null = null
  if (userId) {
    const board = await getLeaderboard(m.id, 200)
    const standing = board.find((entry) => entry.userId === userId)
    if (standing) {
      me = {
        rank: standing.rank,
        points: standing.points,
        callsScored: standing.callsScored,
        exactHits: standing.exactHits,
        closeHits: standing.closeHits,
      }
    }
  }

  const winnerRow = winnerRows[0]
  return {
    matchId: m.id,
    cycle: m.cycle,
    innings: m.innings,
    over: m.over,
    scoring: { correct: CORRECT_POINTS, close: CLOSE_POINTS },
    spotlight: toQuestionView(spotlightRow, counts, mine.get(spotlightRow.id) ?? null),
    winner: winnerRow ? toQuestionView(winnerRow, counts, mine.get(winnerRow.id) ?? null) : null,
    recent: recentRows.map((row) => toQuestionView(row, counts, mine.get(row.id) ?? null)),
    me,
  }
}
