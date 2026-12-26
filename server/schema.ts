/**
 * Pre-schema migration for databases created before "Call it with the crowd".
 * Renames the old polls/poll_votes tables, folds points from the retired
 * over_instances-backed predictions shape into fan_scores and drops it. The
 * current predictions table is created by SCHEMA_SQL below. Every statement is
 * safe to run on a fresh database.
 */
export const LEGACY_MIGRATION_SQL = `
DO $$
BEGIN
  IF to_regclass('public.polls') IS NOT NULL AND to_regclass('public.crowd_questions') IS NULL THEN
    ALTER TABLE polls RENAME TO crowd_questions;
  END IF;
  IF to_regclass('public.poll_votes') IS NOT NULL AND to_regclass('public.crowd_calls') IS NULL THEN
    ALTER TABLE poll_votes RENAME TO crowd_calls;
  END IF;
  IF to_regclass('public.fan_scores') IS NOT NULL THEN
    IF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'fan_scores' AND column_name = 'scored'
    ) THEN
      ALTER TABLE fan_scores RENAME COLUMN scored TO calls_scored;
    END IF;
    IF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'fan_scores' AND column_name = 'first_prediction'
    ) THEN
      ALTER TABLE fan_scores RENAME COLUMN first_prediction TO first_call;
    END IF;
  END IF;
END $$;

-- If both shapes existed (for example an interrupted deploy created the new
-- tables first), the rename above is skipped and the un-scored legacy poll
-- rows are simply retired here.
DROP TABLE IF EXISTS polls, poll_votes;

DO $$
BEGIN
  IF to_regclass('public.predictions') IS NOT NULL AND EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'predictions' AND column_name = 'over_instance_id'
  ) THEN
    CREATE TABLE IF NOT EXISTS fan_scores (
      match_id text NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
      user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      points int NOT NULL DEFAULT 0,
      calls_scored int NOT NULL DEFAULT 0,
      exact_hits int NOT NULL DEFAULT 0,
      close_hits int NOT NULL DEFAULT 0,
      first_call timestamptz,
      updated_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (match_id, user_id)
    );
    INSERT INTO fan_scores (match_id, user_id, points, calls_scored, exact_hits, close_hits, first_call)
    SELECT p.match_id,
           p.user_id,
           COALESCE(SUM(p.points), 0)::int,
           COUNT(*) FILTER (WHERE p.scored_at IS NOT NULL)::int,
           COUNT(*) FILTER (WHERE p.points = 10)::int,
           COUNT(*) FILTER (WHERE p.points = 3)::int,
           MIN(p.created_at)
    FROM predictions p
    WHERE p.points IS NOT NULL
    GROUP BY p.match_id, p.user_id
    ON CONFLICT (match_id, user_id) DO UPDATE SET
      points = fan_scores.points + EXCLUDED.points,
      calls_scored = fan_scores.calls_scored + EXCLUDED.calls_scored,
      exact_hits = fan_scores.exact_hits + EXCLUDED.exact_hits,
      close_hits = fan_scores.close_hits + EXCLUDED.close_hits,
      first_call = LEAST(
        COALESCE(fan_scores.first_call, EXCLUDED.first_call),
        COALESCE(EXCLUDED.first_call, fan_scores.first_call)
      ),
      updated_at = now();
    DROP TABLE predictions;
  END IF;
END $$;

DROP TABLE IF EXISTS over_instances;
`

export const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE,
  name text NOT NULL,
  password_hash text NOT NULL,
  role text NOT NULL DEFAULT 'fan' CHECK (role IN ('fan', 'admin')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS matches (
  id text PRIMARY KEY,
  title text NOT NULL,
  venue text NOT NULL,
  team_a text NOT NULL,
  team_b text NOT NULL,
  overs_per_innings int NOT NULL DEFAULT 5,
  wickets_per_innings int NOT NULL DEFAULT 5,
  cycle int NOT NULL DEFAULT 1,
  innings int NOT NULL DEFAULT 1,
  over int NOT NULL DEFAULT 0,
  balls_in_over int NOT NULL DEFAULT 0,
  over_deliveries int NOT NULL DEFAULT 0,
  legal_balls int NOT NULL DEFAULT 0,
  runs int NOT NULL DEFAULT 0,
  wickets int NOT NULL DEFAULT 0,
  extras int NOT NULL DEFAULT 0,
  target int,
  last_result text,
  last_seq int NOT NULL DEFAULT 0,
  striker text NOT NULL DEFAULT '',
  non_striker text NOT NULL DEFAULT '',
  next_batter_index int NOT NULL DEFAULT 2,
  simulation_enabled boolean NOT NULL DEFAULT true,
  status text NOT NULL DEFAULT 'live',
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS innings (
  id bigserial PRIMARY KEY,
  match_id text NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  cycle int NOT NULL,
  innings int NOT NULL,
  batting_team text NOT NULL,
  bowling_team text NOT NULL,
  runs int NOT NULL DEFAULT 0,
  wickets int NOT NULL DEFAULT 0,
  legal_balls int NOT NULL DEFAULT 0,
  extras int NOT NULL DEFAULT 0,
  target int,
  completed boolean NOT NULL DEFAULT false,
  summary text,
  highlights jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  UNIQUE (match_id, cycle, innings)
);

CREATE TABLE IF NOT EXISTS balls (
  id bigserial PRIMARY KEY,
  match_id text NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  seq int NOT NULL,
  cycle int NOT NULL,
  innings int NOT NULL,
  over int NOT NULL,
  ball_in_over int NOT NULL,
  legal boolean NOT NULL,
  runs_bat int NOT NULL DEFAULT 0,
  extras int NOT NULL DEFAULT 0,
  extra_type text,
  total_runs int NOT NULL DEFAULT 0,
  is_wicket boolean NOT NULL DEFAULT false,
  wicket_type text,
  batter text NOT NULL,
  non_striker text NOT NULL,
  bowler text NOT NULL,
  label text NOT NULL,
  score_runs int NOT NULL,
  score_wickets int NOT NULL,
  score_legal_balls int NOT NULL,
  target int,
  commentary text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (match_id, seq)
);

CREATE INDEX IF NOT EXISTS idx_balls_match_seq ON balls (match_id, seq);
CREATE INDEX IF NOT EXISTS idx_balls_match_cycle_innings ON balls (match_id, cycle, innings);
CREATE INDEX IF NOT EXISTS idx_balls_match_batter ON balls (match_id, batter);

CREATE TABLE IF NOT EXISTS crowd_questions (
  id bigserial PRIMARY KEY,
  match_id text NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  cycle int NOT NULL,
  innings int NOT NULL DEFAULT 0,
  over int NOT NULL DEFAULT 0,
  kind text NOT NULL CHECK (kind IN ('winner', 'over-runs', 'boundary', 'wicket', 'six', 'extra', 'dot-balls')),
  question text NOT NULL,
  options jsonb NOT NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  correct_option text,
  result_label text,
  created_at timestamptz NOT NULL DEFAULT now(),
  closed_at timestamptz
);

CREATE INDEX IF NOT EXISTS idx_crowd_questions_match_cycle ON crowd_questions (match_id, cycle);
CREATE UNIQUE INDEX IF NOT EXISTS uq_crowd_questions_winner ON crowd_questions (match_id, cycle) WHERE kind = 'winner';
CREATE UNIQUE INDEX IF NOT EXISTS uq_crowd_questions_over ON crowd_questions (match_id, cycle, innings, over) WHERE kind <> 'winner';

CREATE TABLE IF NOT EXISTS crowd_calls (
  question_id bigint NOT NULL REFERENCES crowd_questions(id) ON DELETE CASCADE,
  match_id text NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  option_id text NOT NULL,
  points int,
  scored_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (question_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_crowd_calls_match_user ON crowd_calls (match_id, user_id);

CREATE TABLE IF NOT EXISTS predictions (
  id bigserial PRIMARY KEY,
  match_id text NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  cycle int NOT NULL,
  innings int NOT NULL,
  over int NOT NULL,
  bucket text NOT NULL CHECK (bucket IN ('0-5', '6-10', '11+')),
  points int,
  scored_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (match_id, user_id, cycle, innings, over)
);

CREATE INDEX IF NOT EXISTS idx_predictions_match_user ON predictions (match_id, user_id);
CREATE INDEX IF NOT EXISTS idx_predictions_match_over ON predictions (match_id, cycle, innings, over);

CREATE TABLE IF NOT EXISTS fan_scores (
  match_id text NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  points int NOT NULL DEFAULT 0,
  calls_scored int NOT NULL DEFAULT 0,
  exact_hits int NOT NULL DEFAULT 0,
  close_hits int NOT NULL DEFAULT 0,
  first_call timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (match_id, user_id)
);

CREATE TABLE IF NOT EXISTS chat_messages (
  id bigserial PRIMARY KEY,
  match_id text NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_name text NOT NULL,
  text text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_chat_match_id ON chat_messages (match_id, id);

CREATE TABLE IF NOT EXISTS rooms (
  id bigserial PRIMARY KEY,
  code text NOT NULL UNIQUE,
  match_id text NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  name text NOT NULL,
  host_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  closed_at timestamptz
);

CREATE INDEX IF NOT EXISTS idx_rooms_host ON rooms (host_id);

CREATE TABLE IF NOT EXISTS room_members (
  room_id bigint NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_name text NOT NULL,
  role text NOT NULL DEFAULT 'member' CHECK (role IN ('host', 'member')),
  joined_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (room_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_room_members_user ON room_members (user_id);

CREATE TABLE IF NOT EXISTS room_join_requests (
  id bigserial PRIMARY KEY,
  room_id bigint NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_name text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'declined')),
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz,
  UNIQUE (room_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_room_requests_room ON room_join_requests (room_id, status);

CREATE TABLE IF NOT EXISTS room_messages (
  id bigserial PRIMARY KEY,
  room_id bigint NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_name text NOT NULL,
  text text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_room_messages_room ON room_messages (room_id, id);
`

/**
 * Brings tables renamed from the legacy polls schema up to the crowd-call
 * shape: new kind constraint, result labels, scored calls and match scoping.
 */
export const POST_MIGRATION_SQL = `
DO $$
BEGIN
  IF to_regclass('public.crowd_questions') IS NOT NULL THEN
    ALTER TABLE crowd_questions ADD COLUMN IF NOT EXISTS result_label text;
    ALTER TABLE crowd_questions DROP CONSTRAINT IF EXISTS polls_kind_check;
    DELETE FROM crowd_questions a
    USING crowd_questions b
    WHERE a.kind <> 'winner'
      AND b.kind <> 'winner'
      AND a.match_id = b.match_id
      AND a.cycle = b.cycle
      AND a.innings = b.innings
      AND a.over = b.over
      AND a.id > b.id;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'crowd_questions_kind_check') THEN
      ALTER TABLE crowd_questions ADD CONSTRAINT crowd_questions_kind_check
        CHECK (kind IN ('winner', 'over-runs', 'boundary', 'wicket', 'six', 'extra', 'dot-balls'));
    END IF;
  END IF;

  IF to_regclass('public.crowd_calls') IS NOT NULL THEN
    ALTER TABLE crowd_calls ADD COLUMN IF NOT EXISTS points int;
    ALTER TABLE crowd_calls ADD COLUMN IF NOT EXISTS scored_at timestamptz;
    ALTER TABLE crowd_calls ADD COLUMN IF NOT EXISTS match_id text;
    UPDATE crowd_calls c
    SET match_id = q.match_id
    FROM crowd_questions q
    WHERE q.id = c.question_id AND c.match_id IS NULL;
    ALTER TABLE crowd_calls ALTER COLUMN match_id SET NOT NULL;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS uq_crowd_questions_winner ON crowd_questions (match_id, cycle) WHERE kind = 'winner';
CREATE UNIQUE INDEX IF NOT EXISTS uq_crowd_questions_over ON crowd_questions (match_id, cycle, innings, over) WHERE kind <> 'winner';
CREATE INDEX IF NOT EXISTS idx_crowd_calls_match_user ON crowd_calls (match_id, user_id);
`
