import { bucketForRuns, computeUpcomingOver, type Bucket, type UpcomingOver } from './cricket.js'
import { advisoryLock, first, query, tx, type DbClient } from './db.js'
import type { MatchRow } from './types.js'

export const PREDICTION_BUCKETS = ['0-5', '6-10', '11+'] as const
export const PREDICTION_CORRECT_POINTS = 10
export const PREDICTION_CLOSE_POINTS = 3

const CLOSE_BUCKETS: Record<Bucket, Bucket[]> = {
  '0-5': ['6-10'],
  '6-10': ['0-5', '11+'],
  '11+': ['6-10'],
}

export const PREDICTION_BUCKET_OPTIONS: Array<{ id: Bucket; label: string; hint: string }> = [
  { id: '0-5', label: '0–5', hint: 'Tight over' },
  { id: '6-10', label: '6–10', hint: 'Steady' },
  { id: '11+', label: '11+', hint: 'Run fest' },
]

export type PredictionRow = {
  id: number
  match_id: string
  user_id: string
  cycle: number
  innings: number
  over: number
  bucket: Bucket
  points: number | null
  scored_at: Date | string | null
  created_at: Date | string
}

export type PublicPrediction = {
  id: number
  matchId: string
  cycle: number
  innings: number
  over: number
  overLabel: string
  bucket: Bucket
  points: number | null
  scoredAt: string | null
  createdAt: string
}

export type PredictionView = {
  matchId: string
  cycle: number
  upcomingOver: UpcomingOver | null
  buckets: typeof PREDICTION_BUCKET_OPTIONS
  scoring: { correct: number; close: number }
  prediction: PublicPrediction | null
}

function isoOrNull(value: Date | string | null): string | null {
  if (value == null) return null
  return (value instanceof Date ? value : new Date(value)).toISOString()
}

export function publicPrediction(row: PredictionRow, overLabel = `Over ${row.over + 1}`): PublicPrediction {
  return {
    id: row.id,
    matchId: row.match_id,
    cycle: row.cycle,
    innings: row.innings,
    over: row.over,
    overLabel,
    bucket: row.bucket,
    points: row.points,
    scoredAt: isoOrNull(row.scored_at),
    createdAt: isoOrNull(row.created_at) ?? new Date().toISOString(),
  }
}

export type CreatePredictionResult =
  | { ok: true; prediction: PublicPrediction; upcomingOver: UpcomingOver }
  | {
      ok: false
      reason: 'match_not_found' | 'no_upcoming_over' | 'wrong_over' | 'already_predicted'
      upcomingOver: UpcomingOver | null
    }

/**
 * Stores a fan's runs-bucket call for the upcoming over. It shares the
 * simulator's per-match advisory lock, so a prediction either commits before
 * the over's first delivery or is rejected as locked.
 */
export async function createPrediction(
  matchId: string,
  userId: string,
  input: { innings: number; over: number; bucket: Bucket },
): Promise<CreatePredictionResult> {
  return tx(async (client) => {
    await advisoryLock(client, `match:${matchId}`)
    const match = await first<MatchRow>('SELECT * FROM matches WHERE id = $1 FOR UPDATE', [matchId], client)
    if (!match) return { ok: false, reason: 'match_not_found', upcomingOver: null }

    const upcoming = computeUpcomingOver(match)
    if (!upcoming) return { ok: false, reason: 'no_upcoming_over', upcomingOver: null }
    if (input.innings !== upcoming.innings || input.over !== upcoming.over) {
      return { ok: false, reason: 'wrong_over', upcomingOver: upcoming }
    }

    const row = await first<PredictionRow>(
      `INSERT INTO predictions (match_id, user_id, cycle, innings, over, bucket)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (match_id, user_id, cycle, innings, over) DO NOTHING
       RETURNING *`,
      [matchId, userId, match.cycle, upcoming.innings, upcoming.over, input.bucket],
      client,
    )
    if (!row) return { ok: false, reason: 'already_predicted', upcomingOver: upcoming }
    return { ok: true, prediction: publicPrediction(row, upcoming.label), upcomingOver: upcoming }
  })
}

/** Scores every open prediction for an over that has just finished. */
export async function scoreOverPredictions(
  matchId: string,
  cycle: number,
  innings: number,
  over: number,
  overRuns: number,
  client?: DbClient,
): Promise<{ correctBucket: Bucket; scoredCalls: number }> {
  const correctBucket = bucketForRuns(overRuns)
  const rows = await query<{ user_id: string; points: number }>(
    `UPDATE predictions
     SET points = CASE
           WHEN bucket = $5 THEN $6
           WHEN bucket = ANY($7::text[]) THEN $8
           ELSE 0
         END,
         scored_at = now()
     WHERE match_id = $1 AND cycle = $2 AND innings = $3 AND over = $4 AND scored_at IS NULL
     RETURNING user_id, points`,
    [
      matchId,
      cycle,
      innings,
      over,
      correctBucket,
      PREDICTION_CORRECT_POINTS,
      CLOSE_BUCKETS[correctBucket],
      PREDICTION_CLOSE_POINTS,
    ],
    client,
  )
  return { correctBucket, scoredCalls: rows.length }
}

/**
 * Settles predictions left open for an over the match has already moved past
 * (for example if a settlement was skipped). Does not touch the upcoming over.
 */
export async function settleStalePredictions(m: MatchRow, client?: DbClient): Promise<number> {
  const stale = await query<{ cycle: number; innings: number; over: number; over_runs: number }>(
    `SELECT p.cycle, p.innings, p.over, COALESCE(SUM(b.total_runs), 0)::int AS over_runs
     FROM predictions p
     LEFT JOIN balls b
       ON b.match_id = p.match_id AND b.cycle = p.cycle AND b.innings = p.innings AND b.over = p.over
     WHERE p.match_id = $1 AND p.scored_at IS NULL AND (
       p.cycle < $2 OR (p.cycle = $2 AND (p.innings < $3 OR (p.innings = $3 AND p.over < $4)))
     )
     GROUP BY p.cycle, p.innings, p.over`,
    [m.id, m.cycle, m.innings, m.over],
    client,
  )
  let scored = 0
  for (const over of stale) {
    const result = await scoreOverPredictions(m.id, over.cycle, over.innings, over.over, over.over_runs, client)
    scored += result.scoredCalls
  }
  return scored
}

export async function getPredictionView(m: MatchRow, userId: string | null): Promise<PredictionView> {
  await settleStalePredictions(m)
  const upcoming = computeUpcomingOver(m)
  let prediction: PublicPrediction | null = null
  if (upcoming && userId) {
    const row = await first<PredictionRow>(
      `SELECT * FROM predictions
       WHERE match_id = $1 AND user_id = $2 AND cycle = $3 AND innings = $4 AND over = $5`,
      [m.id, userId, m.cycle, upcoming.innings, upcoming.over],
    )
    if (row) prediction = publicPrediction(row, upcoming.label)
  }
  return {
    matchId: m.id,
    cycle: m.cycle,
    upcomingOver: upcoming,
    buckets: PREDICTION_BUCKET_OPTIONS,
    scoring: { correct: PREDICTION_CORRECT_POINTS, close: PREDICTION_CLOSE_POINTS },
    prediction,
  }
}

export async function getUserPredictions(matchId: string, userId: string, limit = 40): Promise<PublicPrediction[]> {
  const rows = await query<PredictionRow>(
    `SELECT * FROM predictions
     WHERE match_id = $1 AND user_id = $2
     ORDER BY cycle DESC, innings DESC, over DESC
     LIMIT $3`,
    [matchId, userId, limit],
  )
  return rows.map((row) => publicPrediction(row))
}
