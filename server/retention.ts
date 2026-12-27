import { config } from './config.js'
import { query, type DbClient } from './db.js'

const FAN_SCORE_UPSERT = `
  ON CONFLICT (match_id, user_id) DO UPDATE SET
    points = fan_scores.points + EXCLUDED.points,
    calls_scored = fan_scores.calls_scored + EXCLUDED.calls_scored,
    exact_hits = fan_scores.exact_hits + EXCLUDED.exact_hits,
    close_hits = fan_scores.close_hits + EXCLUDED.close_hits,
    first_call = LEAST(
      COALESCE(fan_scores.first_call, EXCLUDED.first_call),
      COALESCE(EXCLUDED.first_call, fan_scores.first_call)
    ),
    updated_at = now()`

/**
 * Keeps the continuous demo loop bounded in storage:
 * - ball-by-ball rows and crowd questions: last ARCHIVE_BALL_CYCLES games
 * - crowd calls and predictions older than that are folded into fan_scores
 *   first, so the all-time leaderboard totals never reset
 * - innings: last ARCHIVE_GAME_LIMIT games
 * - fan chat: latest CHAT_KEEP_MESSAGES per match
 * - closed watch parties: removed after ROOM_RETENTION_HOURS
 */
export async function pruneMatchHistory(
  matchId: string,
  currentCycle: number,
  client?: DbClient,
): Promise<void> {
  const ballCutoff = currentCycle - config.archiveBallCycles
  const effectiveGameLimit = Math.max(config.archiveGameLimit, config.archiveBallCycles)
  const gameCutoff = currentCycle - effectiveGameLimit

  if (ballCutoff > 1) {
    await query(
      `INSERT INTO fan_scores (match_id, user_id, points, calls_scored, exact_hits, close_hits, first_call)
       SELECT q.match_id,
              c.user_id,
              COALESCE(SUM(c.points), 0)::int,
              COUNT(*) FILTER (WHERE c.scored_at IS NOT NULL)::int,
              COUNT(*) FILTER (WHERE c.points = 10)::int,
              COUNT(*) FILTER (WHERE c.points = 3)::int,
              MIN(c.created_at)
       FROM crowd_calls c
       JOIN crowd_questions q ON q.id = c.question_id
       WHERE q.match_id = $1 AND q.cycle < $2
       GROUP BY q.match_id, c.user_id
       ${FAN_SCORE_UPSERT}`,
      [matchId, ballCutoff],
      client,
    )
    await query(
      `INSERT INTO fan_scores (match_id, user_id, points, calls_scored, exact_hits, close_hits, first_call)
       SELECT p.match_id,
              p.user_id,
              COALESCE(SUM(p.points), 0)::int,
              COUNT(*) FILTER (WHERE p.scored_at IS NOT NULL)::int,
              COUNT(*) FILTER (WHERE p.points = 10)::int,
              COUNT(*) FILTER (WHERE p.points = 3)::int,
              MIN(p.created_at)
       FROM predictions p
       WHERE p.match_id = $1 AND p.cycle < $2 AND p.scored_at IS NOT NULL
       GROUP BY p.match_id, p.user_id
       ${FAN_SCORE_UPSERT}`,
      [matchId, ballCutoff],
      client,
    )
    await query('DELETE FROM predictions WHERE match_id = $1 AND cycle < $2', [matchId, ballCutoff], client)
    await query('DELETE FROM balls WHERE match_id = $1 AND cycle < $2', [matchId, ballCutoff], client)
    await query('DELETE FROM crowd_questions WHERE match_id = $1 AND cycle < $2', [matchId, ballCutoff], client)
  }

  if (gameCutoff > 1) {
    await query('DELETE FROM innings WHERE match_id = $1 AND cycle < $2', [matchId, gameCutoff], client)
  }

  await query(
    `DELETE FROM chat_messages
     WHERE match_id = $1
       AND id NOT IN (
         SELECT id FROM chat_messages WHERE match_id = $1 ORDER BY id DESC LIMIT $2
       )`,
    [matchId, config.chatKeepMessages],
    client,
  )
}

export async function pruneExpiredRooms(client?: DbClient): Promise<void> {
  await query(
    `DELETE FROM rooms
     WHERE closed_at IS NOT NULL AND closed_at < now() - make_interval(hours => $1)`,
    [config.roomRetentionHours],
    client,
  )
}

export async function runRetentionSweep(
  matchId: string,
  currentCycle: number,
  client?: DbClient,
): Promise<void> {
  await pruneMatchHistory(matchId, currentCycle, client)
  await pruneExpiredRooms(client)
}
