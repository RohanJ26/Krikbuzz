# Krikbuzz Live — Architecture (HLD + LLD)

> **Scope:** the whole repository — a real-time cricket second-screen. This document has two halves: **HLD** (what the
> system is, how it is split and why) and **LLD** (module-by-module contracts, data model, sequences and edge cases).
> Version 2 keeps the required over-predictions contract (`POST /api/matches/:id/predictions`) and replaces the old
> split polls with a second fan game: **Call it with the crowd**. Both games score into one leaderboard.
> For a file-by-file, contract-level reference verified against the source (including every endpoint, event, table,
> hook, component and test), see [`docs/PROJECT_REFERENCE.md`](./PROJECT_REFERENCE.md).

**Stack at a glance**

| Layer | Technology |
| --- | --- |
| Client | React 19, Vite 8, Tailwind CSS v4, TypeScript, `lucide-react` icons |
| Server | Node.js 24, Fastify 5, `ws` 8, TypeScript (run with `tsx`) |
| Data | PostgreSQL (Neon-compatible), Redis (Upstash-compatible; optional with in-process fallbacks) |
| AI | Vercel AI SDK + AI Gateway / any OpenAI-compatible endpoint / Neon AI Gateway — every feature has a deterministic local fallback |
| Tests & ops | Vitest, smoke script, WebSocket load test, Docker Compose + nginx for 2-instance scale-out |

---

# Part 1 — High-Level Design (HLD)

## 1.1 Product in one paragraph

A demo T20 match loops forever, one delivery every 2.5 seconds. Fans open the match centre and get a live scoreboard
pushed over WebSocket, runs-bucket **predictions for the upcoming over** and **Call it with the crowd** questions to
answer for points, a moderated fan chat, grounded AI commentary and Q&A, private watch parties, and an archive of every
finished game. One Node process can serve everything; running several is supported by a Redis leader lease and pub/sub.

## 1.2 Architectural principles

1. **Modular monolith.** One deployable contains HTTP routes, the WebSocket hub, the ball simulator and the AI layer.
   Each concern is a dedicated module with a narrow interface (`server/*.ts`); nothing reaches across layers except
   through those interfaces.
2. **Server authoritative.** The client never computes cricket truth. Runs, wickets, overs, question answers, points
   and rankings are derived on the server from stored ball rows and sent as events.
3. **The database is the source of truth; Redis is the nervous system.** Every state transition commits in Postgres
   first; Redis only carries pub/sub fan-out, the simulator leader lock, room tickets and rate-limit windows.
4. **Atomic writes through one lock.** Ball writes, over transitions and crowd-call settlement share one transaction
   guarded by `pg_advisory_xact_lock('match:demo')`.
5. **Event-driven client.** After the initial snapshot the UI is a reducer over WebSocket frames: `ball`, `over_end`,
   `crowd_update`, `leaderboard`, `innings_end`, `innings_summary`, `chat`, `room_*`.
6. **Graceful degradation.** Redis absent → in-process pub/sub and memory limiter. AI absent → grounded local engine.
   AI returns something unverifiable → rejected and replaced by the local answer.
7. **Deterministic game rules.** The crowd question for an over is a pure function of `(cycle, innings, over)`, so
   every instance generates the same question without coordination.

## 1.3 System context

```mermaid
flowchart LR
  Fan([Fan in browser]) -->|HTTPS + WebSocket| App[Krikbuzz Live<br/>Fastify + ws + Simulator]
  Host([Watch-party host]) --> App
  Admin([Admin / match control]) -->|Bearer admin JWT| App
  App -->|SQL| DB[(PostgreSQL)]
  App <-->|pub/sub, leases, tickets, limits| Cache[(Redis)]
  App -.->|optional, grounded| AI[AI Gateway /<br/>OpenAI-compatible LLM]
  App -->|serves built static assets| Fan
```

## 1.4 Container view

The end-to-end single diagram (with every module list) lives in [`../README.md#architecture`](../README.md#architecture);
this is the HLD container view of the same process.

```mermaid
flowchart TB
  subgraph Browser["Browser — React SPA (web/src)"]
    UI[Components<br/>Scoreboard, CrowdCallPanel, NextOverPanel, ChatPanel, AskPanel,<br/>Leaderboard, PartyHub, RoomPage, ArchiveGame, LiveStats...]
    Hooks[Hooks & providers<br/>useMatchStream, useCrowd, usePrediction, useArchive, useMatchAlerts,<br/>usePictureInPicture, useRoom, useRoomWatch, useRoute, AuthProvider]
    API[api.ts<br/>fetch + Bearer token]
    UI --> Hooks --> API
  end

  subgraph Server["Node process — server/"]
    HTTP[Fastify HTTP<br/>index.ts · app.ts · routes.ts]
    WS[WsHub ws.ts<br/>match feed + room feed]
    SIM[Simulator simulator.ts<br/>leader lease · ball loop]
    subgraph Domains["Domain modules"]
      Games[predictions.ts · crowd.ts<br/>questions, resolve, score]
      Cricket[cricket.ts · teams.ts · state.ts<br/>pure maths + outcome model]
      Facts[facts.ts · players.ts · progress.ts · forecast.ts]
      Archive[archive.ts · retention.ts]
      Rooms[rooms.ts · moderation.ts]
      AILayer[ai.ts · insight.ts]
      Auth[auth.ts · ratelimit.ts]
      Bus[bus.ts · redis.ts<br/>pub/sub or memory]
    end
    DBLayer[db.ts · schema.ts<br/>pool, query/tx/advisoryLock, migrate]
    HTTP --> Domains
    WS --> Domains
    SIM --> Games
    SIM --> Cricket
    SIM --> Facts
    SIM --> Bus
    HTTP --> Bus
    Bus --> WS
    Domains --> DBLayer
  end

  PG[(PostgreSQL — source of truth)]
  Redis[(Redis — optional nervous system)]
  LLM[(AI provider)]

  API -->|REST| HTTP
  Hooks -->|/ws| WS
  DBLayer -->|parameterised SQL| PG
  Bus <--> Redis
  AILayer -.-> LLM
```

## 1.5 Runtime topologies

**Single instance (dev, default).** `pnpm dev` runs `tsx watch server/index.ts`. Fastify serves `/api/*`, `/ws`, and
the built SPA from `web/dist`. The simulator starts in-process and becomes leader immediately when Redis is absent.

**Scaled out (`docker-compose.yml`, `deploy/nginx.conf`).** Two identical app instances sit behind nginx. Each instance
holds a Redis lease (`krikbuzz:simulator:leader`, `PX 4000`, renewed every second). Only the leader bowls; every
instance fans out events it receives from Redis pub/sub to its own WebSocket clients. `POST /api/matches/:id/simulate`
on a standby publishes `step` on `krikbuzz:simulator:control`, which the leader consumes.

```mermaid
sequenceDiagram
  participant B as Browser A
  participant I1 as Instance 1 (leader)
  participant R as Redis
  participant I2 as Instance 2 (standby)
  participant B2 as Browser B
  I1->>I1: SET leader NX PX 4000 (ok)
  I2->>R: SET leader NX PX 4000 (nil → standby)
  loop every 2.5 s
    I1->>I1: TX ball + over + crowd scoring
    I1->>R: PUBLISH ball {live, scorecard, progress}
    R-->>I2: message
    I2-->>B2: ws frame
    R-->>I1: message
    I1-->>B: ws frame
  end
```

## 1.6 Key journeys

### A. A ball is bowled (live feed)

1. Leader simulator ticks → `doBowlOnce()` opens a transaction and takes `pg_advisory_xact_lock('match:demo')`.
2. Rolls an outcome (`rollOutcome`: wicket 5.8%, wide 3.2%, no-ball 1.2%, runs 89.8%).
3. Inserts the ball row (`seq = matches.last_seq + 1`), updates `innings`, advances `matches` (score, over, innings,
   cycle, striker rotation).
4. If the over ended, settles that over's predictions (`+10` exact bucket, `+3` adjacent) and crowd question from the
   stored balls and writes points.
5. If the game ended, settles the game-winner question and runs the retention sweep.
6. After commit, publishes a `ball` event (with `live`, `scorecard`, and `progress` series), then `crowd_update`,
   `over_end`, `leaderboard`, `innings_end`, `innings_summary` as they apply. Commentary is generated asynchronously.

### B. Predictions and Call it with the crowd

**Predict the next over (contract API).**

1. The live page's **Predict the next over** panel calls `GET /api/matches/:id/predictions` for the upcoming over
   (`computeUpcomingOver`: the current over until its first delivery, otherwise the next over; `null` in the last over).
2. Fan taps a bucket → `POST /api/matches/:id/predictions { innings, over, bucket }` (`bucket` ∈ `0-5` / `6-10` / `11+`).
3. The route authenticates, rate-limits (60/min per fan per match), then inserts inside a transaction that takes the
   same `pg_advisory_xact_lock('match:demo')` as the ball writer. It accepts only the upcoming over, so a prediction
   either commits before the over's first ball or gets `409 WRONG_OVER` (locked); a second prediction for the same
   over hits `UNIQUE (match_id, user_id, cycle, innings, over)` and returns `409 ALREADY_PREDICTED`.
4. When the over ends, the simulator's final-ball transaction runs `scoreOverPredictions`: `+10` for the exact bucket,
   `+3` for an adjacent bucket, `0` otherwise, stamped with `scored_at`. The `over_end` (with `scoredPredictions`),
   `crowd_update` and fresh `leaderboard` events follow.

**Call it with the crowd.**

1. Client opens the live page → `GET /api/matches/:id/crowd`.
2. Server ensures the game-winner question and the current over's question exist (deterministic seed), settles any
   stale open question, then returns `spotlight`, `winner`, `recent[]`, `me` with per-option live tallies.
3. Fan taps an option → `POST /api/matches/:id/crowd/:questionId/call { optionId }`.
4. Server authenticates, rate-limits, checks the question is open and belongs to the live over, validates the option,
   inserts into `crowd_calls` (`ON CONFLICT DO NOTHING` → duplicate gets `409 ALREADY_CALLED`), and publishes
   `crowd_update` so every open browser refreshes its split.
5. When the final ball of that over commits, the simulator resolves the answer from stored balls, writes `points`
   (`+10` correct; `+3` one option away on bucket questions) into `crowd_calls`, marks the question closed, and
   publishes `crowd_update`, `over_end` and a fresh `leaderboard`. The UI shows the result, the fan's points, the
   percentage of the crowd that got it right, and the next over's (different) question.

### C. Ask the match (grounded AI)

1. `POST /api/matches/:id/ask` → optional auth, per-user/IP rate limit.
2. `ai.ts` resolves a provider (AI Gateway / OpenAI-compatible / Neon). If none, the local `insight.ts` engine answers.
3. The model can call read-only tools (`get_scorecard`, `get_last_over`, … `get_crowd_leaderboard`) that run
   parameterised SQL against the match. Every tool result is recorded as evidence.
4. The answer is accepted only if every number in it appears in the evidence; otherwise the local grounded answer is
   returned. Unknown questions get a fixed refusal.

### D. Watch parties

1. Host creates a room (`#/party`) and shares `#/room/:code`.
2. Visitors only *request* entry; the host approves or declines live (`room_request` → `room_request_resolved`).
3. Admitted members get a one-time 90-second ticket (`POST /api/rooms/:code/ticket`) that the private room WebSocket
   consumes on upgrade. The room feed is isolated from the public match feed and carries membership, presence, typing
   and moderated room chat.

## 1.7 Non-functional characteristics

| Concern | Approach |
| --- | --- |
| Consistency | Single Postgres transaction + per-match advisory lock for every state change; `matches.last_seq` is a durable monotonic counter; unique constraints (`crowd_calls(question_id,user_id)`, `predictions(match_id,user_id,cycle,innings,over)`, `balls(match_id,seq)`) make duplicates impossible. |
| Latency | Ball is published right after commit; `progress` and `scorecard` are built in parallel and attached to the ball event. Typical fan-out is single-digit milliseconds locally; reconnect replay fills gaps. |
| Ordering | Ball frames carry `seq`; clients ignore `seq <= lastSeq` and buffer frames while replaying (`ws.ts`). |
| Scale-out | Stateless HTTP/WS instances + Redis pub/sub + leader lease. State that must be consistent lives in Postgres. |
| Storage bounds | Retention sweep trims balls, innings, crowd questions/calls, predictions, chat and closed rooms; crowd-call and prediction totals are folded into `fan_scores` before their rows are dropped, so leaderboards never reset. |
| Security | scrypt password hashes, HMAC-SHA256 JWTs (7-day expiry), role checks, parameterised SQL, Zod request validation, rate limits, security headers, AI moderation. |
| Resilience | Redis optional, AI optional with grounded fallback, WebSocket auto-reconnect with exponential backoff, SPA error/retry states, simulator leases recover automatically when an instance dies. |
| Accessibility | Semantic landmarks, tablist keyboard support, ARIA labels/live regions, focus rings, labelled forms, option buttons with `aria-pressed`, skeletons with `sr-only` status text. |

---

# Part 2 — Low-Level Design (LLD)

## 2.1 Repository map

```
web/ (React 19 + Vite + Tailwind v4, mobile-first)
  index.html                 title + meta description
  src/main.tsx               React root
  src/styles.css             Tailwind v4 theme tokens (dark navy, amber primary, green accent) + fonts
  src/App.tsx                shell: Header, route switch, AuthModal, dialogs/toasts, PiP host, alerts
  src/types.ts               shared API/event/domain types
  src/lib/
    api.ts                   typed fetch client + ApiError + token storage
    auth.tsx                 AuthProvider: token + user, sign in/up/out
    useMatchStream.ts        WS reducer: snapshot, replay, reconnect, events
    useMatchData.ts          generic keyed resource + useCrowd, useGameBalls, useLiveScorecard, useSquads, usePlayerStats, useForecast
    useRoute.ts              hash router: hub, live, party, room/:code, archive/:game
    useMatchAlerts.ts        fours/sixes/wickets/room alerts + browser notifications
    alertSound.ts, notify.ts sound + Notification API helpers
    usePictureInPicture.ts   document-PiP score widget lifecycle
    useRoom.ts, useRoomWatch.ts, watchRoom.ts  party room state, WS ticket, alert ticks
    liveSummary.ts, highlights.ts  commentary/highlight helpers, PiP summary text
    format.ts, cn.ts         formatting + class merge
  src/components/
    Header.tsx               brand, status pill, alert bell, route nav, auth
    LiveMatchPage.tsx        live tab shell (Live, Scorecard, Squads, Overs, Graphs, Highlights, Commentary) + sticky score
    Scoreboard.tsx           live score card + batters/bowlers
    MatchForecast.tsx        Monte-Carlo projection card
    NextOverPanel.tsx        Predict the next over (runs bucket, locks at first ball, +10/+3)
    CrowdCallPanel.tsx       Call it with the crowd (question, options, crowd bars, points, recent calls, standing)
    AskPanel.tsx, ChatPanel.tsx, Leaderboard.tsx, AdminPanel.tsx
    LiveStats.tsx            match pulse: worm, run-rate, par comparison
    BallFeed.tsx, OversPanel.tsx, HighlightsPanel.tsx, ScorecardPanel.tsx, SquadsPanel.tsx
    InningsBreakdown.tsx, SummaryDialog.tsx, OverToast.tsx
    MatchCentre.tsx          hub: live card + archive + series ledger
    ArchiveGame.tsx, useArchive.ts  archived game pages and replay
    PartyHub.tsx, RoomPage.tsx, RoomChat.tsx  watch parties
    ScorePipHost.tsx, AlertToasts.tsx, PlayerStatsDialog.tsx, AuthModal.tsx, Panel.tsx

server/ (Fastify 5 + ws, TypeScript, modular monolith)
  index.ts          boot, startup log, graceful SIGINT/SIGTERM shutdown
  app.ts            buildApp(): config assert, seed + migrate, Fastify, security headers/CORS, static web/dist,
                    SPA fallback, error handler, Redis/bus/WS/simulator wiring, close()
  routes.ts         every REST endpoint (auth, matches, archive, crowd, chat, ask, simulate, rooms)
  config.ts         env resolution (+ .env file loading), assertProductionConfig()
  db.ts             pg Pool, query/first/tx/advisoryLock, migrate() runs legacy → schema → post migrations
  schema.ts         SCHEMA_SQL (fresh schema) + LEGACY_MIGRATION_SQL + POST_MIGRATION_SQL
  auth.ts           scrypt hashing, HS256 JWT sign/verify, normalizeEmail
  predictions.ts    over predictions: upcoming-over guard, insert, scoring, stale sweep, views (contract API)
  crowd.ts          Call it with the crowd: question bank, rotation, resolution, scoring, tallying, views, stale sweep
  simulator.ts      leader lease, tick loop, control channel, ball transaction, event emission, commentary trigger
  cricket.ts        pure maths: overs text, run/required rate, buckets, results, weighted outcome model, labels
  state.ts          buildLive(), serializeBall(), buildState() snapshot
  facts.ts          parameterised SQL: match/scorecard/recent balls/leaderboard/chat/public mappers
  players.ts        squads, per-player tournament stats, live scorecard assembly
  progress.ts       worm/run-rate series + 2nd-innings comparison
  forecast.ts       2000-sample Monte-Carlo win probability + projection
  archive.ts        archive list, series ledger, per-game detail (scorecard, overs, FoW, replay, honours)
  retention.ts      bounded storage sweep + fan_scores folding
  rooms.ts          watch-party persistence, membership, requests, tickets, messages
  bus.ts            EventBus: Redis pub/sub or in-memory
  ws.ts             upgrade router, match & room sockets, snapshot + replay + buffering, presence, backpressure
  ratelimit.ts      sliding-window limiter (Redis ZSET Lua, memory fallback)
  redis.ts          Redis connection + shared error logger
  moderation.ts     rule layer: leet-normalised profanity/slurs/threats/PII/links
  ai.ts             provider resolution, commentary, tool-using Ask, innings summary, AI moderation
  insight.ts        grounded local Q&A + summary fallback engine
  teams.ts          team/player rosters, batting/bowling team helpers
  seed.ts           idempotent admin user + demo match + innings seed
  types.ts          MatchRow, BallRow, InningsRow, ChatRow, scorecard types
  scripts/          smoke.ts (8-step live check), loadtest.ts (N WebSocket clients, fan-out latency)

tests/              Vitest suites (unit + contract + realtime)
deploy/nginx.conf   2-instance load balancer
docker-compose.yml  app ×2 + Postgres + Redis + nginx
docs/ARCHITECTURE.md this document
```

## 2.2 Domain model

```mermaid
erDiagram
  users ||--o{ crowd_calls : makes
  users ||--o{ predictions : makes
  users ||--o{ chat_messages : writes
  users ||--o{ fan_scores : owns
  users ||--o{ rooms : hosts
  users ||--o{ room_members : joins
  users ||--o{ room_join_requests : requests
  users ||--o{ room_messages : writes
  matches ||--o{ innings : has
  matches ||--o{ balls : records
  matches ||--o{ predictions : frames
  matches ||--o{ crowd_questions : asks
  matches ||--o{ chat_messages : carries
  matches ||--o{ fan_scores : totals
  matches ||--o{ rooms : stages
  crowd_questions ||--o{ crowd_calls : receives
  rooms ||--o{ room_members : admits
  rooms ||--o{ room_join_requests : receives
  rooms ||--o{ room_messages : carries

  users {
    uuid id PK
    text email UK
    text name
    text password_hash
    text role "fan or admin"
    timestamptz created_at
  }
  matches {
    text id PK
    text title
    text venue
    text team_a
    text team_b
    int overs_per_innings
    int wickets_per_innings
    int cycle
    int innings
    int over
    int balls_in_over
    int over_deliveries
    int legal_balls
    int runs
    int wickets
    int extras
    int target
    text last_result
    int last_seq
    text striker
    text non_striker
    int next_batter_index
    boolean simulation_enabled
    text status "live or finished"
    timestamptz updated_at
  }
  innings {
    bigserial id PK
    text match_id FK "UK with cycle, innings"
    int cycle
    int innings
    text batting_team
    text bowling_team
    int runs
    int wickets
    int legal_balls
    int extras
    int target
    boolean completed
    text summary
    jsonb highlights
    timestamptz created_at
    timestamptz completed_at
  }
  balls {
    bigserial id PK
    text match_id FK "UK with seq"
    int seq
    int cycle
    int innings
    int over
    int ball_in_over
    boolean legal
    int runs_bat
    int extras
    text extra_type
    int total_runs
    boolean is_wicket
    text wicket_type
    text batter
    text non_striker
    text bowler
    text label "3.4, 4.6wd"
    int score_runs
    int score_wickets
    int score_legal_balls
    int target
    text commentary
    timestamptz created_at
  }
  crowd_questions {
    bigserial id PK
    text match_id FK
    int cycle
    int innings
    int over
    text kind "winner, over-runs, boundary, wicket, six, extra, dot-balls"
    text question
    jsonb options "[{id,label,hint?}]"
    text status "open or closed"
    text correct_option
    text result_label
    timestamptz created_at
    timestamptz closed_at
  }
  crowd_calls {
    bigint question_id PK,FK
    uuid user_id PK,FK
    text match_id FK
    text option_id
    int points "null until settled"
    timestamptz scored_at
    timestamptz created_at
  }
  predictions {
    bigserial id PK
    text match_id FK "UK with user_id, cycle, innings, over"
    uuid user_id FK
    int cycle
    int innings
    int over
    text bucket "0-5, 6-10, 11+"
    int points "null until the over ends"
    timestamptz scored_at
    timestamptz created_at
  }
  fan_scores {
    text match_id PK,FK
    uuid user_id PK,FK
    int points
    int calls_scored
    int exact_hits
    int close_hits
    timestamptz first_call
    timestamptz updated_at
  }
  chat_messages {
    bigserial id PK
    text match_id FK
    uuid user_id FK
    text user_name
    text text
    timestamptz created_at
  }
  rooms {
    bigserial id PK
    text code UK
    text match_id FK
    text name
    uuid host_id FK
    timestamptz created_at
    timestamptz closed_at
  }
  room_members {
    bigint room_id PK,FK
    uuid user_id PK,FK
    text user_name
    text role "host or member"
    timestamptz joined_at
  }
  room_join_requests {
    bigserial id PK
    bigint room_id FK "UK with user_id"
    uuid user_id FK
    text user_name
    text status "pending, approved, declined"
    timestamptz created_at
    timestamptz decided_at
  }
  room_messages {
    bigserial id PK
    bigint room_id FK
    uuid user_id FK
    text user_name
    text text
    timestamptz created_at
  }
```

### Data dictionary — rules that matter

| Table | Key rules / indexes |
| --- | --- |
| `matches` | One row per match (`id = 'demo'`). Holds the live cursor (`cycle`, `innings`, `over`, `balls_in_over`), the current score, striker/non-striker, `target`, `last_result` (previous finished game's result), `last_seq` (durable ball counter) and `simulation_enabled` (the admin pause switch, shared across instances). |
| `innings` | `UNIQUE (match_id, cycle, innings)`; one row per innings, updated in the ball transaction; stores AI `summary` + `highlights`. |
| `balls` | `UNIQUE (match_id, seq)`; `label` is display text (`3.4`, `4.6wd`); `score_*` are cumulative snapshots after that ball (used for scorecards, progress and archive). Indexed by `(match_id, seq)`, `(match_id, cycle, innings)`, `(match_id, batter)`. |
| `crowd_questions` | `kind` ∈ `winner`, `over-runs`, `boundary`, `wicket`, `six`, `extra`, `dot-balls`; `options` is `jsonb [{id,label,hint?}]`; `status` ∈ `open/closed`; `correct_option` + `result_label` set exactly once at settlement. Partial unique indexes: **one winner question per `(match_id, cycle)`** and **one over question per `(match_id, cycle, innings, over)`**. |
| `crowd_calls` | `PRIMARY KEY (question_id, user_id)` — one call per fan per question. `option_id`, `points` (null until settled), `scored_at`, plus denormalised `match_id` for leaderboard queries. Indexed by `(match_id, user_id)`. Cascade delete with the question. |
| `predictions` | Pre-over runs-bucket calls: `bucket` ∈ `0-5`, `6-10`, `11+`; `points` / `scored_at` written when the over ends. `UNIQUE (match_id, user_id, cycle, innings, over)` — one prediction per fan per over. Indexed by `(match_id, user_id)` and `(match_id, cycle, innings, over)`. |
| `fan_scores` | Lifetime rolled totals (`points`, `calls_scored`, `exact_hits` = 10-point calls, `close_hits` = 3-point calls, `first_call`). Written only by retention folding; leaderboard unions it with live `crowd_calls` and live `predictions`. |
| `chat_messages` | Public match chat, last 50 read, newest 500 kept. |
| `rooms` / `room_members` / `room_join_requests` / `room_messages` | Watch-party state. Membership is the authorisation source for room sockets and room APIs; requests are unique per `(room_id, user_id)`. |

**Migrations.** `migrate()` runs three idempotent scripts every boot:
1. `LEGACY_MIGRATION_SQL` — renames legacy `polls`/`poll_votes` into `crowd_questions`/`crowd_calls` when present,
   folds rows of the retired `over_instances`-backed `predictions` shape (detected by its `over_instance_id` column)
   into `fan_scores` and drops that shape plus `over_instances`; the current `predictions` table is created by
   `SCHEMA_SQL`.
2. `SCHEMA_SQL` — `CREATE TABLE/INDEX IF NOT EXISTS` for the complete current schema.
3. `POST_MIGRATION_SQL` — normalises renamed tables (kind constraint, result label column, `crowd_calls.points`,
   `scored_at`, backfills `match_id`), removes duplicate per-over questions, then creates the partial unique indexes.

## 2.3 Simulation engine and match state machine

**Roles.** `cricket.ts` is pure and deterministic (given an outcome); `simulator.ts` owns the loop, persistence and
events; `crowd.ts` settles fan questions. The simulator knows nothing about HTTP.

### Ball transaction (`doBowlOnce`)

```
tx:
  advisoryLock('match:demo')                     -- serialises all writers for this match
  match = SELECT ... FOR UPDATE
  if !simulation_enabled && !force → return null -- admin "stop" or non-leader tick
  outcome = rollOutcome()                        -- weighted table (see below)
  compute next striker/non-striker/score/over
  seq = match.last_seq + 1
  INSERT balls(...)
  UPDATE innings ...
  UPDATE matches SET cycle, innings, over, score, striker..., last_seq = seq
  if overEnded:
      balls = loadOverBalls(cycle, innings, over)
      overRuns = Σ total_runs
      predictions = scoreOverPredictions(matchId, cycle, innings, over, overRuns)       -- +10/+3 points
      overQuestions = scoreOverQuestions(match, cycle, innings, over, balls, overRuns)  -- settles + points
  if gameEnded:
      winnerQuestions = scoreWinnerQuestion(match, endedCycle, result)
      runRetentionSweep(nextCycle)
commit
emit: ball → crowd_update* → over_end → leaderboard → innings_end/summary → (async) commentary
```

**Transitions**

| Boundary | Condition | Effect |
| --- | --- | --- |
| Over ends | 6 legal balls, or innings/game ends | `over = over + 1`, `balls_in_over = 0`, strike rotates, predictions + over question settle |
| Innings ends | wickets = 5, legal balls = 30, or chase reached | reset score/over; switch batting team; if 1st innings → `target = runs + 1`, innings = 2; if 2nd → `cycle + 1`, `last_result = computeResult(...)`, back to innings 1, winner question settles, retention sweep |
| Ball outcome weights | `wicket 0.058`, `wide 0.032`, `noball 0.012`, `runs 0.898` | runs distribution `0:0.305, 1:0.285, 2:0.115, 3:0.015, 4:0.135, 6:0.075`; wicket types bowled/caught/lbw/stumped/run out; no-ball extras |
| Wicket | `is_wicket` | `next_batter_index + 1`, striker replaced from batting roster |

**Leader election & control.** With Redis: `SET krikbuzz:simulator:leader <instanceId> NX PX 4000`, refreshed every
second (`PEXPIRE` when owned). Only the leader runs ticks; `step()` on a standby publishes `step` on
`krikbuzz:simulator:control` (and falls back to local enqueue in single-instance / `localStep` test mode). Stop
releases the lock with a compare-and-delete Lua script. `tickTimer` self-schedules at `ballIntervalMs` minus elapsed
work and is `unref()`ed so it never blocks shutdown.

**Commentary.** After commit, a fire-and-forget task asks `commentate()` (AI with timeout; local `fallbackCommentary`
otherwise), persists it only if the ball row still has `commentary IS NULL`, then publishes `{ type:'commentary', seq }`.

## 2.4 Fan games — over predictions (`predictions.ts`) and Call it with the crowd (`crowd.ts`)

### Over predictions — the required contract

`computeUpcomingOver(match)` = `{ innings, over: match.over_deliveries === 0 ? match.over : match.over + 1, label }`, or
`null` once that would be the last over or beyond (`over >= overs_per_innings`).

`createPrediction(matchId, userId, { innings, over, bucket })` runs in a transaction:

```
advisoryLock('match:demo')
match = SELECT ... FOR UPDATE
upcoming = computeUpcomingOver(match)            → null: 409 NO_UPCOMING_OVER
if body.innings/over ≠ upcoming                  → 409 WRONG_OVER (over has started or is not the next one)
INSERT INTO predictions (...) ON CONFLICT (match_id, user_id, cycle, innings, over) DO NOTHING
                                                 → no row: 409 ALREADY_PREDICTED
```

Because it holds the simulator's advisory lock, the prediction either commits before the first ball of the over or
sees the advanced cursor and is rejected — the lock is exact to the ball. Scoring happens inside that over's final-ball
transaction: `scoreOverPredictions` computes `bucketForRuns(Σ total_runs)` and sets `points = 10` for the exact bucket,
`3` for an adjacent bucket (`0-5↔6-10`, `6-10↔0-5/11+`, `11+↔6-10`) and `0` otherwise, with `scored_at = now()`.
`settleStalePredictions(match)` scores any open prediction for an over the match has already passed (safety net after
crashes); `getPredictionView` returns the upcoming over, options, scoring and the caller's prediction, while
`getUserPredictions` returns the caller's last 40 predictions with points.

| Method & path | Auth | Request | Response / errors |
| --- | --- | --- | --- |
| `GET /api/matches/:id/predictions` | optional Bearer | — | `{ matchId, cycle, upcomingOver, buckets[{id,label,hint}], scoring:{correct,close}, prediction }` |
| `GET /api/matches/:id/predictions/mine` | required | — | `{ matchId, predictions[] }` (newest first, 40 max) |
| `POST /api/matches/:id/predictions` | required | `{ innings, over, bucket }` (`bucket` ∈ `0-5` / `6-10` / `11+`) | `201 { prediction, upcomingOver }`. `400 VALIDATION`, `401 UNAUTHORIZED`, `409 WRONG_OVER / NO_UPCOMING_OVER / ALREADY_PREDICTED`, `429 RATE_LIMITED` (60/min per fan per match). |

### Crowd game — question bank & rotation

| Kind | Question template | Options (`id → label`) | Correct answer from balls | Partial credit (`+3`) |
| --- | --- | --- | --- | --- |
| `over-runs` | How many runs will Over N produce? | `0-5`, `6-10`, `11+` | `bucketForRuns(Σ total_runs)` | adjacent bucket |
| `boundary` | Will Over N include a boundary? | `yes`, `no` | any `runs_bat ≥ 4` | — |
| `wicket` | Will a wicket fall in Over N? | `yes`, `no` | any `is_wicket` | — |
| `six` | Will Over N produce a six? | `yes`, `no` | any `runs_bat = 6` | — |
| `extra` | Will Over N have a wide or no-ball? | `yes`, `no` | any `extra_type ≠ null` | — |
| `dot-balls` | How many dot balls in Over N? | `0-1`, `2-3`, `4+` | `total_runs = 0` count bucketed | adjacent bucket |
| `winner` | Who wins Game N? | `a` (team A), `tie`, `b` (team B) | result string mapped to a/tie/b | — |

**Rotation formula:** `kind = SPOTLIGHT_KINDS[(over + innings * 2 + cycle * 5) mod 6]`.
Consecutive overs differ by construction; each five-over innings uses five distinct kinds; the innings and game
offsets shift the window so across games every kind appears. The same formula runs on every instance and in the
simulator, so question creation needs no coordination.

**Seeding.** `ensureQuestions(match)` inserts the game-winner row (`innings = 0, over = 0`) and the live over's row
with `ON CONFLICT DO NOTHING`. `scoreOverQuestions` also creates-and-settles the over's question if nobody opened the
panel during that over, so the recent-results feed is always complete.

### Settlement & scoring

```ts
resolveOverCall(kind, balls, overRuns, over): Resolution
  → { correctOption, resultLabel, partialOptions[] }
pointsForPick(pick, resolution): 10 | 3 | 0
```

Settlement runs **inside the final-ball transaction**:

```
UPDATE crowd_questions SET status='closed', closed_at=now(), correct_option=$2, result_label=$3 WHERE id=$1
UPDATE crowd_calls
   SET points = CASE WHEN option_id=$2 THEN 10 WHEN option_id = ANY($4) THEN 3 ELSE 0 END,
       scored_at = now()
 WHERE question_id=$1 AND scored_at IS NULL
RETURNING user_id
```

Guarantees:
- A call is only accepted while `status = 'open'` **and** the question matches the match's current
  `(cycle, innings, over)` (winner: current `cycle`). Once the over ends, `resolveStaleQuestions`/settlement flips
  status, so late calls get `409 QUESTION_CLOSED`.
- The unique PK `(question_id, user_id)` plus `ON CONFLICT DO NOTHING` makes duplicate calls a `409 ALREADY_CALLED`.
- Calls accepted within the transaction window are scored by the settlement update (`scored_at IS NULL`), so no call
  is ever silently dropped.
- `resolveStaleQuestions(match)` is the safety net: any open question whose moment passed (previous over, previous
  innings, previous game) is resolved from stored balls on the next read or call request.

### Reading the crowd — `buildCrowd(match, userId)`

```
ensureQuestions → resolveStaleQuestions
select: winner (current cycle), spotlight (current over, kind ≠ winner),
        recent (last 3 closed non-winner questions of the cycle, excluding the live over)
aggregate: SELECT question_id, option_id, COUNT(*) FROM crowd_calls WHERE question_id = ANY($1) GROUP BY 1,2
mine:      SELECT ... WHERE question_id = ANY($1) AND user_id = $2
me:        rank + totals from getLeaderboard(matchId, 200)
```

`CrowdQuestionView` = `{ id, kind, cycle, innings, over|null, question, status, options[{id,label,hint,votes,pct,isCorrect}],
totalCalls, myCall, myPoints, myScored, correctOption, resultLabel }`. `pct` is rounded percentage of calls;
`isCorrect` is null while open. Returned shape: `{ matchId, cycle, innings, over, scoring:{correct,close}, spotlight,
winner, recent[], me }`.

### API contract

| Method & path | Auth | Request | Response / errors |
| --- | --- | --- | --- |
| `GET /api/matches/:id/crowd` | optional Bearer | — | `CrowdView`. 404 `MATCH_NOT_FOUND`. |
| `POST /api/matches/:id/crowd/:questionId/call` | required | `{ optionId }` | `200 { question }`. `400 VALIDATION`, `401 UNAUTHORIZED`, `404 QUESTION_NOT_FOUND`, `409 QUESTION_CLOSED / ALREADY_CALLED`, `429 RATE_LIMITED` (30/min per user per match). |

**Leaderboard query** (`facts.getLeaderboard`) unions lifetime `fan_scores` with live `crowd_calls` and live
`predictions` (so both fan games feed one points table):

```sql
rolled    = SELECT user_id, points, calls_scored, exact_hits, close_hits, first_call FROM fan_scores WHERE match_id=$1
live      = SELECT user_id, SUM(points), COUNT(*) FILTER (WHERE scored_at IS NOT NULL),
                   COUNT(*) FILTER (WHERE points=10), COUNT(*) FILTER (WHERE points=3), MIN(created_at)
            FROM crowd_calls WHERE match_id=$1 GROUP BY user_id
predicted = same aggregate over predictions WHERE match_id=$1 GROUP BY user_id
combined  = rolled UNION ALL live UNION ALL predicted → per-user sums
ORDER BY points DESC, exact_hits DESC, first_call ASC NULLS LAST, name ASC
```

### Concurrency summary

| Race | Resolution |
| --- | --- |
| Two fans call at once | Independent inserts; PK protects per-user duplicates; `crowd_update` broadcast refreshes tallies. |
| Call arrives as the over's last ball commits | Ball tx holds `pg_advisory_xact_lock('match:demo')`; the call route does not take that lock, so either the call commits before settlement (scored) or after `status='closed'` commits. A call that lands between the update and commit simply fails `status='open'` on its own check/re-read; if it reads before commit, its `INSERT` still succeeds only if `questions.status='open'` was observed — bounded by the per-statement read. `resolveStaleQuestions` on every read closes anything stale. |
| Server restarts mid-over | Deterministic seeding + `resolveStaleQuestions` reconstructs missing questions and settles past ones from `balls`; `settleStalePredictions` scores any prediction whose over has passed. |
| Duplicate call from double-click | UI pending flag; server PK + `ALREADY_CALLED`. |
| Prediction arrives as the over's first ball commits | The prediction route takes the same `pg_advisory_xact_lock('match:demo')` as the ball writer, so it is either committed first (scored) or sees the advanced over and gets `409 WRONG_OVER`. |

## 2.5 Realtime layer (`ws.ts`, `bus.ts`)

- **Upgrade router:** `/ws` only. `?room=<code>&ticket=<ticket>` → room socket; otherwise `?matchId=demo&since=<seq>` →
  match socket. Unknown match → `{type:'error'}` then close 4404.
- **Match socket lifecycle:** snapshot (`buildState`, tagged with `since`) → replay missed balls after `since` in order →
  flush frames buffered while replaying (balls ≤ lastSentSeq dropped) → send `{type:'synced', lastSeq}`.
- **Fan-out:** `EventBus` subscription pushes every published event to each match socket. Backpressure: sockets with
  `bufferedAmount > 4 MB` are terminated. Ping/pong every 25 s terminates dead sockets.
- **Room socket lifecycle:** consumes the one-time ticket, loads the room + member, sends `room_state`, broadcasts
  presence, relays `typing` (throttled 1.5 s), supports host-only filtering and targeted revoke/close.
- **Event catalogue** (server → client):

| Type | Payload | Client effect |
| --- | --- | --- |
| `state` | full snapshot: match, live, upcomingOver, scorecard, recentBalls, leaderboard, progress | replace store |
| `ball` | serialized ball + `live`, `scorecard`, `progress` | append ball, refresh derived views |
| `commentary` | `{ seq, text, engine }` | attach line to ball |
| `over_end` | `{ label, runs, question, correctOption, resultLabel, scoredCount, scoredPredictions, inningsEnded }` | toast |
| `crowd_update` | `{ questionId, scoredCalls? }` | bump `crowdTick` → refetch `/crowd` |
| `leaderboard` | `{ leaderboard[] }` | replace leaderboard |
| `innings_end` / `innings_summary` | scorecard summary / AI three highlights | summary dialog |
| `chat` | `{ message }` | append chat |
| `simulation` | `{ simulationEnabled }` | admin panel state |
| `synced`, `pong`, `error` | status | connection state |
| `room_*` | room state/message/request/presence/typing/closed | party UI |

- **Client reconnect:** `useMatchStream` keeps `lastSeq`; reconnects with backoff 0.5 s → 4 s, passes `since`, shows
  “catching up” until `synced`, deduplicates by `seq`.

## 2.6 REST API reference

| Method | Path | Auth | Notes |
| --- | --- | --- | --- |
| GET | `/api/health` | — | `{ status: 'ok' }` |
| GET | `/api/config` | — | `{ publicAppUrl }` |
| POST | `/api/auth/signup` | — | `{ email, password, name? }` → 201 `{ token, user }`; email = `ADMIN_EMAIL` → admin; 409 `EMAIL_TAKEN`; 429 |
| POST | `/api/auth/login` | — | `{ email, password }` → `{ token, user }`; 401 `INVALID_CREDENTIALS`; 429 after 10 failures/5 min |
| GET | `/api/auth/me` | Bearer | `{ user }` |
| GET | `/api/matches` | — | matches with live summary + upcoming over |
| GET | `/api/matches/:id` | — | full state snapshot |
| GET | `/api/matches/:id/balls?since=` | — | balls after seq (≤ 2000) |
| GET | `/api/matches/:id/game/balls` | — | every ball of the live game |
| GET | `/api/matches/:id/scorecard` | — | live scorecard |
| GET | `/api/matches/:id/squads` | — | both squads + tournament summaries |
| GET | `/api/matches/:id/players/:name` | — | tournament profile |
| GET | `/api/matches/:id/leaderboard` | — | prediction + crowd-call standings (union with `fan_scores`) |
| GET | `/api/matches/:id/forecast` | — | Monte-Carlo projection |
| GET | `/api/matches/:id/predictions` | optional | upcoming over, buckets, scoring, caller's prediction (see 2.4) |
| GET | `/api/matches/:id/predictions/mine` | Bearer | caller's recent predictions with points |
| POST | `/api/matches/:id/predictions` | Bearer | `{ innings, over, bucket }` for the upcoming over → 201; 409 `WRONG_OVER` / `NO_UPCOMING_OVER` / `ALREADY_PREDICTED`; 429 |
| GET | `/api/matches/:id/crowd` | optional | CrowdView (see 2.4) |
| POST | `/api/matches/:id/crowd/:questionId/call` | Bearer | make a call |
| GET/POST | `/api/matches/:id/chat` | POST Bearer | history / send `{ text }` (201); 422 `MODERATION_BLOCKED`; 429 |
| POST | `/api/matches/:id/ask` | optional | `{ question }` → `{ answer, engine, toolsUsed, tookMs }` |
| POST | `/api/matches/:id/simulate` | admin | `{ action: start/stop/step }` |
| GET | `/api/matches/:id/archive?limit=` | — | finished games + series ledger |
| GET | `/api/matches/:id/archive/:game` | — | game detail; 409 `GAME_IS_LIVE`; 404 `GAME_NOT_FOUND` |
| POST | `/api/rooms` | Bearer | create room → `{ room, viewer }` |
| GET | `/api/rooms` | Bearer | my rooms + pending counts |
| GET | `/api/rooms/:code` | optional | access state (`anonymous/none/pending/declined/member/host`) + scoped payload |
| POST | `/api/rooms/:code/request` | Bearer | ask to join |
| POST | `/api/rooms/:code/requests/:id` | host | approve/decline |
| POST | `/api/rooms/:code/members/:userId/remove` | host | revoke access |
| POST | `/api/rooms/:code/leave` | member | leave |
| POST | `/api/rooms/:code/close` | host | end room |
| POST | `/api/rooms/:code/ticket` | member | one-time 90 s WS ticket |
| GET/POST | `/api/rooms/:code/messages` | member | room chat (same moderation + rate limits) |

**Error envelope:** `{ error: string, code?: string, ...extra }`; `HttpError(status, message, code, extra)` thrown in
routes, formatted by the Fastify error handler. Zod validation errors become `400 VALIDATION`. Request bodies cap at
64 KB.

## 2.7 AI layer (`ai.ts`, `insight.ts`, `moderation.ts`)

- **Provider resolution** (`AI_PROVIDER=auto|gateway|...`): Vercel AI Gateway (`AI_GATEWAY_API_KEY` / `VERCEL_OIDC_TOKEN`)
  → OpenAI-compatible (`AI_BASE_URL` + `AI_API_KEY`) → Neon AI Gateway (`NEON_AI_GATEWAY_*`). Models: `AI_MODEL_FAST`
  (commentary/moderation), `AI_MODEL_ASK` (Q&A). Unavailable providers log once and fall back.
- **Commentary:** prompt contains only the current delivery facts; 2.2 s timeout; fallback `fallbackCommentary` is
  always valid; persisted only once.
- **Ask the match:** tool-using generation (`stopWhen: stepCountIs(8)`, 15 s timeout) with read-only SQL tools
  (scorecard, last over, player stats, boundaries, top bowlers, score, leaderboard, etc.). Every tool result is
  recorded as evidence; the output is accepted only when every number appears in evidence, otherwise the deterministic
  `insight.ts` engine answers. Out-of-scope → fixed refusal.
- **Innings summary:** generated once per innings at innings end (AI JSON or local rules) with exactly three
  highlights; stored on `innings` and pushed as `innings_summary`.
- **Moderation:** `moderation.ts` synchronous rules (leet-normalised profanity/slurs/threats/PII/links) → hidden or
  blocked before storage; `moderateMessage` adds a model pass when configured; blocked → 422.
- **Rate limits:** Ask 60/min per user/IP; chat 5 messages per 10 s; crowd calls 30/min; predictions 60/min per fan
  per match; signup 60/min; login failures 10/5 min.

## 2.8 Analytics, archive & retention

- **Progress (`progress.ts`):** per-innings cumulative series from `balls.score_*`, run rates, 2nd-innings par
  comparison at the same legal balls. Rebuilt on each ball and shipped inside the `ball` event (so the Graphs tab and
  room clients stay live without another request).
- **Forecast (`forecast.ts`):** 2000 seeded simulations of the rest of the innings (stored recent run/ball rates) →
  win probability, projected range, headline. Deterministic for a given state (same inputs → same numbers).
- **Archive (`archive.ts`):** games are cycles. `listArchive` groups finished games with both innings scores, result,
  timestamps, AI summaries and a series ledger (wins, ties, highest total, average first innings, streak).
  `getArchiveGame` returns the live-game conflict, or full detail for recent games (scorecard, over summaries, fall of
  wickets, replay balls, top performers, player of the match) and lightweight detail for old ones.
- **Retention (`retention.ts`):** on boot and after every completed game: for games older than
  `ARCHIVE_BALL_CYCLES` (30) fold `crowd_calls` and scored `predictions` totals into `fan_scores`, then delete those
  predictions, balls and crowd questions (calls cascade) — the fold-before-delete order keeps all-time leaderboard
  totals intact; for games older than `ARCHIVE_GAME_LIMIT` (200) delete innings; trim chat to `CHAT_KEEP_MESSAGES`
  (500); delete rooms closed more than `ROOM_RETENTION_HOURS` (48) ago.

## 2.9 Watch parties (`rooms.ts` + room sockets)

- **Access states:** `anonymous`, `none`, `pending`, `declined`, `member`, `host`. `GET /api/rooms/:code` returns only
  the payload the state permits (members/messages to admitted users, pending requests to the host).
- **One-time ticket:** Redis (or memory) value `krikbuzz:room:ticket:<ticket>` → `{ code, userId }`, 90 s TTL,
  consumed on WebSocket upgrade so it cannot be replayed.
- **Events:** `room_state`, `room_message`, `room_request` / `room_request_resolved` (host-only),
  `room_member_joined` / `room_member_left`, `room_presence`, `room_typing`, `room_access_revoked`, `room_closed`.
  Revoked/closed rooms close affected sockets with 4403/4410.
- **Room chat:** same moderation and rate limits as public chat; membership checked on every read/write.

## 2.10 Auth & security

- **Passwords:** scrypt (`N=16384, r=8, p=1`, 16-byte salt, 64-byte key) stored as `scrypt$salt$hash`; verification via
  `timingSafeEqual`.
- **Tokens:** self-signed HS256 JWT (`sub, email, name, role, iat, exp`), 7-day expiry, `AUTH_SECRET` (production
  refuses the dev default). `getAuthUser` validates signature + expiry then re-loads the user from Postgres, so role
  changes take effect immediately.
- **Authorisation:** `requireUser` (401) and `requireAdmin` (403) per route; admin email bootstrap in seed; room
  membership/host checks; a valid session alone never grants access to another fan's room or another match's data.
- **Input validation:** Zod schemas per endpoint; parameterised SQL everywhere; id regexes; body size cap; CORS
  wildcard is intentional for the public demo API, while CSP report-only + `nosniff` + `X-Frame-Options: SAMEORIGIN`
  + `Permissions-Policy` are set on every response.
- **Rate limiting:** Redis sliding-window log (Lua ZSET) with per-process memory fallback, per-IP / per-user /
  per-email buckets.

## 2.11 Frontend architecture

```mermaid
flowchart TB
  App[App.tsx] --> Stream[useMatchStream<br/>reducer: match, live, balls, leaderboard, chat,<br/>summary, overResult, crowdTick]
  App --> Header & AuthModal & OverToast & SummaryDialog & ScorePipHost & AlertToasts
  App --> Route{useRoute}
  Route -->|hub| MatchCentre --> ArchiveGame
  Route -->|live| LiveMatchPage
  Route -->|party| PartyHub
  Route -->|room| RoomPage --> RoomChat
  LiveMatchPage --> Scoreboard & MatchForecast & NextOverPanel & CrowdCallPanel & AskPanel & ChatPanel & Leaderboard & AdminPanel
  LiveMatchPage --> ScorecardPanel & SquadsPanel & OversPanel & LiveStats & HighlightsPanel & BallFeed & PlayerStatsDialog
  CrowdCallPanel --> useCrowd[useCrowd hook] --> ApiCrowd[api.crowd / api.callCrowd]
  NextOverPanel --> usePrediction[usePrediction hook] --> ApiPrediction[api.prediction / api.predictOver]
```

- **State ownership:** `useMatchStream` owns realtime match data (single reducer, dedup by `seq`); `useAuth` owns the
  token/user; `useCrowd` and other `useKeyedResource` hooks own request-scoped server data keyed by a refresh key
  (cycle/innings/over/tick). Local component state is limited to form/selection/pending UI.
- **CrowdCallPanel:** builds a refresh key from `matchId, cycle, innings, over, userId, crowdTick, version`; renders the
  spotlight question, the game-winner question, a standing strip (`me`), and the last two settled calls. Options are
  buttons with `aria-pressed`, animated crowd-fill bars (`pct`), vote counts, a pending spinner, correct-answer accent
  on settlement, and a locked-in pill. Refetches on every `crowd_update` and on each new over.
- **NextOverPanel:** builds a refresh key from `matchId, cycle, innings, upcomingOver.over, userId, version`; shows the
  three run buckets with hints, locks immediately after a successful `POST /predictions`, maps `WRONG_OVER` /
  `ALREADY_PREDICTED` / 429 to inline messages, prompts sign-in through `onRequireAuth`, and resets automatically when
  the next over is scheduled.
- **Live page layout:** two-column grid on `lg` (left: Scoreboard, MatchForecast, NextOverPanel, CrowdCallPanel; right: Ask, Chat,
  Leaderboard, Admin), tabs for Scorecard/Squads/Overs/Graphs/Highlights/Full Commentary, sticky live score summary
  that appears once the scoreboard scrolls away, Picture-in-Picture score widget on tab switch, alert toasts and
  optional browser notifications.
- **Accessibility:** native buttons/links, tablist roving tabindex with arrow/Home/End keys, labelled dialogs, focus
  rings, `aria-live` for toasts, skeletons with `sr-only` status text, text contrast on the dark theme tokens.

## 2.12 Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | — (required) | Postgres connection |
| `REDIS_URL` | unset | Pub/sub, leader lease, tickets, rate limits (memory fallback when unset) |
| `AUTH_SECRET` / `JWT_SECRET` | dev string | JWT signing (required in production) |
| `PORT`, `HOST` | `3000`, `0.0.0.0` | HTTP listen |
| `SIM_INTERVAL_MS` | `2500` | Ball cadence (min 1000) |
| `PUBLIC_APP_URL` / `APP_URL` | unset | Origin used in invite links |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` / `ADMIN_NAME` | `admin@krikbuzz.dev` / `Admin@12345` | Admin bootstrap |
| `ARCHIVE_BALL_CYCLES` (30), `ARCHIVE_GAME_LIMIT` (200), `CHAT_KEEP_MESSAGES` (500), `ROOM_RETENTION_HOURS` (48) | | Retention bounds |
| `AI_PROVIDER`, `AI_GATEWAY_API_KEY`/`VERCEL_OIDC_TOKEN`, `AI_BASE_URL`+`AI_API_KEY`, `NEON_AI_GATEWAY_*`, `AI_MODEL_FAST`, `AI_MODEL_ASK`, `AI_RETRY_MS`, `AI_COMMENTARY_TIMEOUT_MS` | auto | AI provider + models + timeouts |

## 2.13 Testing, scripts & operations

| Command | What it checks |
| --- | --- |
| `pnpm typecheck` | `tsc --noEmit` over server, web and tests |
| `pnpm build` | `vite build` + typecheck |
| `pnpm test` | Vitest: `cricket` (pure maths), `crowd` (rotation, resolution, scoring), `auth`, contract (health, auth, balls, over-prediction lock/scoring/leaderboard, crowd call lifecycle + scoring + leaderboard, chat moderation/limits, ask), `insights` (forecast, crowd question serving/settlement), `players`, `progress`, `realtime` (replay ordering, 50-client fan-out), `rooms`, `archive` |
| `pnpm smoke` | 8-step live check against a running server (health, matches, auth, state, balls, ask, crowd, WebSocket ball) |
| `CLIENTS=50 BALLS=4 pnpm loadtest` | WebSocket fan-out latency and missed-ball accounting |
| `pnpm dev` / `pnpm preview` | Dev server (tsx watch) / production-style build + server |

Deployment notes: `pnpm build` produces `web/dist`, which `app.ts` serves with immutable asset caching and
`no-cache` HTML. `docker-compose.yml` runs two app instances + Postgres + Redis behind nginx (`deploy/nginx.conf`).
Graceful shutdown (`SIGINT/SIGTERM`) stops timers, closes WebSocket rooms/sockets, then releases Redis/DB pools with
an 8-second force-exit guard.

## 2.14 Design decisions & trade-offs

| Decision | Why | Trade-off / when to revisit |
| --- | --- | --- |
| One question per over, deterministic rotation | Zero coordination between instances; every over is fresh; testable pure logic | Not adaptive to match context; could bias rotation by difficulty if desired |
| Two fan games: pre-over bucket predictions + live questions | The required `POST /predictions` contract keeps its “predict the next over, locked when it starts” rules while the crowd game adds variety with a live-only lock | Two point sources, unified by the leaderboard union; the extra lock path is shared with the ball writer via the per-match advisory lock |
| Points carry +10 correct / +3 adjacent | Simple, uniform, maps directly onto `exact_hits` / `close_hits` | Yes/no questions are all-or-nothing; difficulty-weighted points possible |
| Settle inside the ball transaction | Score and answer are never inconsistent; leaderboard event is guaranteed after | Ball transaction does slightly more work (one small select + two updates) |
| `fan_scores` lifetime roll-up | Leaderboard survives retention pruning without unbounded table growth | Needs the fold-then-delete order in retention |
| Question answer derived from `balls` rows | Auditable and replayable; no stored answer flags needed | Resolution queries must stay aligned with new question kinds |
| Redis optional | Local dev and previews work with zero infra; single process is still correct | Multi-instance requires Redis (leader lease + pub/sub) |
| Self-signed JWT + scrypt | No auth vendor; simple fan accounts; stateless tokens | No refresh/revocation list; fine for demo, swap in managed auth for production |
| AI behind a grounding guard | Never show invented cricket stats | Slightly more conservative answers when evidence check fails |
| Two-column live dashboard | Scoreboard + game panel above the fold; social + AI tools alongside | On mobile stacks vertically, so sticky score and tabs carry navigation |

## 2.15 Extension points

- **New crowd question kind:** add to `SPOTLIGHT_KINDS`, `overSeed`, `resolveOverCall`, the kind constraint, and a unit
  test. Rotation, seeding, API views, scoring and the UI pick it up automatically.
- **New realtime event:** publish via `bus.publish({ type, matchId, ... })`, add to the client `ServerEvent` union and
  reducer.
- **New AI tool:** add a `tool()` with parameterised SQL in `ai.ts`; evidence capture and grounding guards apply
  automatically.
- **New archive view:** extend `archive.ts` lookups; archive pages consume `getArchiveGame`.
