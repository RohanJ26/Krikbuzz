# Krikbuzz Live — real-time cricket match centre

A live cricket second-screen for match day: a ball-by-ball scoreboard that updates in well under a second for every
connected fan, **Call it with the crowd** — a new fan question almost every over, answered against the crowd for points
on the leaderboard — a moderated fan chat, grounded AI commentary and an "Ask the match" assistant that is not allowed
to invent numbers.

Deep dives: the complete code-verified reference (every module, endpoint, event, table, hook, component and test) is in
[`docs/PROJECT_REFERENCE.md`](docs/PROJECT_REFERENCE.md); the HLD + LLD narrative is in
[`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

Built for the Krikbuzz Live hackathon problem statement. Everything runs from one Node process (Fastify + WebSocket hub +
ball simulator + AI layer) with a React mobile-first client, PostgreSQL for durable state and Redis for pub/sub,
leader election and rate limits. On Vercel-style ephemeral workspaces the pinned Neon Postgres and Upstash Redis
environment variables are used as-is.

---

## Contents

- [Quick start](#quick-start)
  - [Watch-party invite links](#watch-party-invite-links)
  - [Storage retention](#storage-retention)
  - [Admin access](#admin-access)
  - [Test logins](#test-logins)
- [Features mapped to the brief](#features-mapped-to-the-brief)
  - [Bonus items not implemented](#bonus-items-not-implemented)
  - [AI notes](#ai-notes)
  - [AI usage log](#ai-usage-log)
- [API contract](#api-contract)
  - [WebSocket](#websocket)
  - [Scoring and match format](#scoring-and-match-format)
- [Architecture](#architecture)
- [Tests, smoke and load checks](#tests-smoke-and-load-checks)
- [Scaling to two instances (G1)](#scaling-to-two-instances-g1)
  - [What breaks first at 100,000 fans](#what-breaks-first-at-100000-fans)
- [Walkthrough answers](#walkthrough-answers)
- [Environment variables](#environment-variables)

---

## Quick start

```bash
pnpm install
cp .env.example .env   # set DATABASE_URL (and AUTH_SECRET before deploying)
pnpm build:web         # builds the React client into web/dist
pnpm dev               # Fastify serves the UI, API and /ws on http://localhost:3000
```

Open `http://localhost:3000`. The demo match (`id: demo`) is seeded on boot and the simulator starts bowling a delivery
every 2.5 seconds, looping forever.

For UI iteration with hot reload, run the API and Vite side by side:

```bash
pnpm dev            # terminal 1 — API + WebSocket on :3000
pnpm dev:web        # terminal 2 — Vite on :5173, proxies /api and /ws to :3000
```

Required environment variables are listed in `.env.example`. Only `DATABASE_URL` is mandatory; `REDIS_URL` is optional
locally (an in-process event bus and in-memory rate limiter are used when Redis is absent) and AI credentials are
optional because every AI feature has a deterministic, grounded fallback engine.

### Watch-party invite links

Invite links use the app's public origin (`PUBLIC_APP_URL` when set, otherwise the origin the host is viewing).
Visitors who are not signed in land on the invite screen and are prompted to sign in to Krikbuzz first, then ask the host
to be admitted. The `*.v0.build` preview host is session-bound: opening those links outside the owner's v0 session gets a
host-level `Unauthorized` before Krikbuzz loads, so set `PUBLIC_APP_URL` to the public deployment before sharing.

### Storage retention

The demo match loops forever, so storage is bounded automatically: ball-by-ball rows, crowd questions and over
predictions are kept for the latest `ARCHIVE_BALL_CYCLES` games (default 30) — older crowd-call and prediction points
are folded into `fan_scores` before those rows are dropped, so all-time leaderboard totals never reset — archive
innings are kept for the latest `ARCHIVE_GAME_LIMIT` games (default 200), fan chat keeps the latest
`CHAT_KEEP_MESSAGES` messages per match, and closed rooms are deleted after `ROOM_RETENTION_HOURS`. The sweep runs on
boot and after every completed game.

### Admin access

The first account whose email equals `ADMIN_EMAIL` (default `admin@krikbuzz.dev`, password `Admin@12345`) gets the
`admin` role. Admins can pause, resume or single-step the simulator from the UI **Match control** panel or with
`POST /api/matches/demo/simulate`. Change `ADMIN_PASSWORD` and `AUTH_SECRET` before deploying anywhere real.

### Test logins

| Role | Email | Password | Notes |
| --- | --- | --- | --- |
| Admin (match control) | `admin@krikbuzz.dev` | `Admin@12345` | Seeded on boot from `ADMIN_EMAIL` / `ADMIN_PASSWORD` (`server/seed.ts`), role `admin`; can pause, resume or single-step the simulator. Verified on the live deployment (`POST /api/auth/login` → 200, `user.role: "admin"`). |
| Fan | any email, e.g. `fan@krikbuzz.dev` | 6+ characters, e.g. `Fan@12345` | Fans are not seeded. Register once with the **Sign up** form or `POST /api/auth/signup`; that account is then a normal fan login. |

```bash
curl -s -X POST https://hackathon-problem-analysis.vercel.app/api/auth/signup \
  -H 'content-type: application/json' \
  -d '{"email":"fan@krikbuzz.dev","password":"Fan@12345","name":"Test Fan"}'
# 201 → { "token": "…", "user": { "email": "fan@krikbuzz.dev", "role": "fan", … } }
```

---

## Features mapped to the brief

| Area | Status | What is implemented |
| --- | --- | --- |
| M1 Auth and roles | Implemented | Email/password signup + login, scrypt password hashes, HMAC-SHA256 JWT bearer tokens (7-day expiry), `fan` / `admin` roles enforced server-side on every protected route. |
| M2 Live feed | Implemented | Every delivery stored in `balls` with a monotonic `seq`, legal balls only counted for overs, runs/wickets/overs/CRR/RRR computed from the ball row, scorecard + run rate exposed by `/api/matches/:id` and pushed on every ball. |
| M3 Realtime | Implemented | `ws` hub at `/ws?matchId=demo&since=<seq>`. Each connection gets a full state snapshot, then every missed ball after `since` in ascending order, then buffered live ball events, then `{ type: "synced" }`. Ball rows are published over Redis pub/sub (or the in-process bus) the moment the transaction commits. |
| M4 Predictions | Implemented | `POST /api/matches/:id/predictions {innings, over, bucket}` accepts `bucket` ∈ `0-5` / `6-10` / `11+` for the **upcoming over only**, under the same per-match advisory lock as the ball writer, so a prediction either commits before the first ball or gets `409 WRONG_OVER` (locked). One prediction per fan per over (`UNIQUE (match_id, user_id, cycle, innings, over)` → `409 ALREADY_PREDICTED`). The simulator scores it in the over's final-ball transaction: +10 for the right bucket, +3 for an adjacent bucket, 0 otherwise; points feed the live leaderboard (union of live predictions, live crowd calls and rolled `fan_scores`). The live page's **Predict the next over** panel calls this API. |
| Fan game — Call it with the crowd | Implemented (extra) | Alongside predictions, one question per over from a rotating bank of six kinds — over runs (0–5 / 6–10 / 11+), boundary, wicket, six, wide or no-ball, and dot balls (0–1 / 2–3 / 4+). The rotation offset shifts every innings and game, so consecutive overs never repeat and each five-over innings shows five different questions. Fans see the live crowd split as they call, one call per fan per question (`PRIMARY KEY (question_id, user_id)`), and points land the moment the over ends: +10 for the correct call, +3 one option away on the bucket questions. A game-winner question runs all game and settles when the game ends. The simulator settles questions inside the same transaction as the final ball, broadcasts `crowd_update` + `leaderboard`, and the leaderboard is the all-time points table. |
| M5 Fan chat | Implemented | Authenticated chat stored in `chat_messages`, fanned out over WebSocket, rate-limited to 5 messages per 10 seconds per fan per match (HTTP 429 + `Retry-After`), and AI-moderated with a rule layer first then a model layer; blocked messages return HTTP 422. |
| M6 AI | Implemented | One line of commentary per ball generated from the ball data only, persisted and pushed asynchronously so it never blocks the ball feed. "Ask the match" answers only from DB-backed tools and refuses out-of-scope questions. Innings end triggers an AI summary (up to three highlights) pushed to every fan. Every feature has a deterministic local fallback (see [AI usage log](#ai-usage-log)). |
| M7 Product quality | Implemented | Mobile-first responsive layout, loading skeletons, empty states, error states with retry, connection status, keyboard-accessible dialogs/forms, focus rings, ARIA live regions and labels. |
| G1 Scale out | Implemented | Redis pub/sub fan-out across instances and a Redis leader lease so only one simulator bowls. `docker-compose.yml` runs two app instances behind nginx to prove it. |
| G2 Innings summary | Implemented | Generated when an innings ends (`innings_summary` event) and shown in a dialog with up to three highlights. |
| Bonus — match alerts & simulator controls | Partial | Match alerts (bell toggle in the header) for fours, sixes, wickets and watched-room messages — synthesized sounds plus browser notifications while the tab is open (including hidden) or the Picture-in-Picture widget is open — plus simulator admin controls on the live page (pause, resume, step one ball). No Web Push when the app is closed (see [Bonus items not implemented](#bonus-items-not-implemented)). |
| Bonus — match archive | Implemented | The match centre home lists the live game plus every finished game, newest first with timestamps and day groups. Each game opens a historical scorecard: final result, both innings, AI summaries and highlights, and — for recent games — full batting/bowling scorecards, over-by-over run bars, fall of wickets, match honours and a ball-by-ball replay. Hash routes (`#/`, `#/live`, `#/archive/:game`) make every game linkable. |
| Live match analytics | Implemented (extra) | **Match pulse** on the live page (and inside watch parties): a score worm comparing the 2nd innings against the 1st at the same stage, a run-rate chart (CRR for both innings plus the required rate), par-score comparison, projection and RRR chips. Series arrive in the state snapshot and are rebuilt and pushed on every ball event. |
| Match forecast | Implemented (extra) | A 2000-sample seeded Monte Carlo simulation of the rest of the innings (modelled on the stored ball distribution) → win probability split, projected total/range, chase equation and a plain-English headline, cached per live state. |
| Scorecard, squads & player profiles | Implemented | Live two-innings scorecard, both squads with tournament totals and live-role tags, an overs breakdown, a filterable highlights feed, full commentary, and a player dialog with career batting/bowling stats plus recent innings and spells. |
| Picture-in-Picture & alerts | Implemented | Switching tabs opens a Document Picture-in-Picture live score widget (customisable over chips, batters/bowler, chase equation, room message banner) and closes it on return. Optional synthesized sounds and browser notifications fire for fours, sixes, wickets and watched-room messages. A web manifest and notification-click service worker make the app installable; the worker does not cache responses (see below). |
| Private watch parties | Implemented (extra) | Authenticated fans create a room (`#/party` → `#/room/:code`) and share the invite link. Anyone with the link can only *request* entry; the host approves or declines each request live, sees online members, can remove people or end the room. Admitted members get the same live score, Match pulse charts, ball feed and a private, moderated, rate-limited room chat with typing indicators, presence dots and a one-time-ticket WebSocket that is isolated from the public match feed. |

### Bonus items not implemented

The optional bonus items from the brief are listed here with their real status so nothing is implied that the code does not do:

| Bonus item | Status | Detail |
| --- | --- | --- |
| Push notifications for wickets | Partial | Alerts fire as synthesized sounds and browser `Notification`s while the tab is open (including hidden) or the Picture-in-Picture widget is open (`useMatchAlerts`, `notify.ts`). There is no Web Push — no service-worker `push` handler, no `PushManager` subscription, no VAPID keys — so a closed app receives nothing. |
| PWA that works offline for the scorecard | Not implemented | The web manifest (`public/manifest.webmanifest`) and `public/sw.js` make the app installable and handle notification clicks, but `sw.js` has no `fetch`/cache handler and there is no offline fallback — the scorecard needs a connection. |
| Voice "Ask the match" | Not implemented | The Ask panel and `POST /api/matches/:id/ask` are text only; there is no speech recognition or speech output. |

### AI notes

- Provider resolution (`server/ai.ts`): Vercel AI Gateway (OIDC token or `AI_GATEWAY_API_KEY`), any OpenAI-compatible
  endpoint (`AI_BASE_URL` + `AI_API_KEY`), or the Neon AI Gateway variables when present. Model IDs are configurable
  with `AI_MODEL_FAST` and `AI_MODEL_ASK`.
- If the provider is missing, has no credits or fails, the server logs once and uses the deterministic local engine in
  `server/insight.ts` / `server/cricket.ts`. The UI shows which engine answered (`AI · grounded` vs `Data engine ·
  grounded`) and how many data checks the answer used. On the live deployment no LLM credential is attached, so the app
  is running on the grounded local engine (see [AI usage log](#ai-usage-log)).
- **How hallucinated stats are prevented**: the LLM only sees tool results from server-side, parameterised SQL queries
  against the match's stored balls, scorecard, over facts and leaderboard. Each Ask tool response is recorded as
  evidence; after generation the answer is rejected and replaced by the local grounded answer unless every number in
  the text appears in the evidence (and in the JSON facts for innings summaries). Commentary prompts receive only the
  current delivery facts. Unknown questions get a fixed refusal: *"I can only answer questions using this match's stored
  data."*

### AI usage log

Where a model is called, which model slot it uses, how the prompt is grounded, and what answers when it is not available.
All four call sites are in `server/ai.ts`; model IDs are configurable with `AI_MODEL_FAST` / `AI_MODEL_ASK`, and the
defaults shown are the ones in the code.

| Feature | Trigger | Model slot | Default model (Vercel AI Gateway / Neon AI Gateway / OpenAI-compatible) | Grounding | Fallback when no provider or the call fails |
| --- | --- | --- | --- | --- | --- |
| Ball-by-ball commentary | `commentate()` — once per delivery, called asynchronously from `server/simulator.ts` so the ball feed is never blocked | `fast` | `google/gemini-3.5-flash-lite` / `deepseek-v4-1-flash-1214-fast` / `gpt-4o-mini` | Prompt carries only the current delivery facts (batter, bowler, outcome, score after, overs, target); one line, max 20 words; 2.2 s timeout (`AI_COMMENTARY_TIMEOUT_MS`) | `fallbackCommentary()` in `server/cricket.ts`; frame sent with `engine: "local"`, UI shows `Data engine · grounded` |
| "Ask the match" | `answerMatchQuestion()` — `POST /api/matches/:id/ask` (15 s timeout) | `ask` | `google/gemini-3.8-flash` / `kimi-k3-1-pro-fast` / `AI_MODEL_FAST` or `gpt-4o-mini` | Up to 8 tool steps over 12 read-only `get_*` tools backed by parameterised SQL. An answer with numbers that do not appear in the tool evidence is rejected (warn + fallback), and out-of-scope questions get the fixed refusal | `localAnswer()` in `server/insight.ts`; response has `engine: "local"` |
| Innings summary | `summarizeInnings()` — at innings end from `server/simulator.ts` (9 s timeout) | `fast` | fast slot | `buildInningsFacts()` JSON derived from the stored balls; structured output of a two-sentence summary + 2–4 highlights (first three kept); every number in the summary and highlights must appear in the facts | `localInningsSummary()` in `server/insight.ts` |
| Chat moderation | `moderateMessage()` — fan chat and room chat (`POST …/chat`, `POST …/messages`) | `fast` | fast slot | Rule layer (`ruleModeration()`) runs first and blocks obvious abuse/links without a model call; only messages that pass the rules get a structured model verdict (`Output.object`) | Rules-only result (a message that passes the rule layer is allowed) |

Provider selection (`buildProvider()`, `AI_PROVIDER=auto`): Vercel AI Gateway when `AI_GATEWAY_API_KEY` or
`VERCEL_OIDC_TOKEN` is set → any OpenAI-compatible endpoint when `AI_BASE_URL` + `AI_API_KEY` are set → Neon AI Gateway
when `NEON_AI_GATEWAY_BASE_URL` + `NEON_AI_GATEWAY_TOKEN` are set → otherwise the local grounded engine
(`AI_PROVIDER=local` forces it). No model is called for anything else: scoring, predictions, crowd calls, forecasts,
analytics, archive summaries and rate limits are all deterministic SQL/code.

Runtime log lines to check: `[ai] provider: <label>` (or `none (grounded local engine)`) once at boot, and
`[ai] <label> call failed, using grounded local engine: <reason>` on fallback. A failed call pauses the remote provider
for 30 s; auth/credit/quota failures pause it for at least 30 min (`AI_RETRY_MS`).

Status on the live deployment (checked 27 Dec 2026): no LLM credential is attached, so every AI feature is served by
the grounded local engine — `POST /api/matches/demo/ask` returns `{"engine":"local","toolsUsed":[]}`, and no model
calls or AI usage are incurred.

---

## API contract

All endpoints are JSON. `Authorization: Bearer <token>` for authenticated routes.

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/api/health` | `{ "status": "ok" }` |
| GET | `/api/config` | `{ publicAppUrl }` — public origin used for watch-party invite links. |
| POST | `/api/auth/signup` | `{ email, password, name? }` → `{ token, user }` (201). Email matching `ADMIN_EMAIL` becomes admin. |
| POST | `/api/auth/login` | `{ email, password }` → `{ token, user }` |
| GET | `/api/auth/me` | Current user for a bearer token. |
| GET | `/api/matches` | List of matches with live summary and `upcomingOver`. |
| GET | `/api/matches/:id` | Full state: match, live, upcomingOver, scorecard, recentBalls, leaderboard, progress. |
| GET | `/api/matches/:id/balls?since=<seq>` | Every ball with `seq > since`, ascending, capped at 2000. |
| GET | `/api/matches/:id/game/balls` | Every ball of the current game (`cycle`), for the live tabs, overs, highlights and replay. |
| GET | `/api/matches/:id/scorecard` | Live two-innings scorecard with batting/bowling lines. |
| GET | `/api/matches/:id/squads` | Both squads with tournament summaries and live-role tags. |
| GET | `/api/matches/:id/players/:name` | Tournament profile for a roster player (batting/bowling summaries + recent logs), 404 `PLAYER_NOT_FOUND`. |
| GET | `/api/matches/:id/forecast` | Monte Carlo forecast: win probability, projected range, favourite, headline. |
| GET | `/api/matches/:id/archive?limit=<n>` | Finished games newest first (game number, timestamps, both innings, result, `hasScorecard`) plus the series ledger: wins, ties, highest total, average first innings, current streak. |
| GET | `/api/matches/:id/archive/:game` | One archived game. Recent games include scorecards, over-by-over summaries, fall of wickets, replay `balls`, top performers and player of the match; older games keep final scores, AI summaries and highlights. `409 GAME_IS_LIVE` for the live game, `404 GAME_NOT_FOUND` otherwise. |
| GET | `/api/matches/:id/predictions` | Auth optional. The upcoming over (`upcomingOver`), bucket options, scoring and the caller's prediction for that over (`prediction`). |
| GET | `/api/matches/:id/predictions/mine` | Auth. The caller's recent over predictions with `points` and `scoredAt`. |
| POST | `/api/matches/:id/predictions` | Auth. `{ innings, over, bucket }` (`bucket` ∈ `0-5` / `6-10` / `11+`) for the upcoming over → `{ prediction, upcomingOver }` (201). 409 `WRONG_OVER` (over already started or not the upcoming over), `NO_UPCOMING_OVER`, `ALREADY_PREDICTED`. |
| GET | `/api/matches/:id/crowd` | Auth optional. The current over question (`spotlight`), the game-winner question (`winner`), the last three settled calls (`recent`) and the caller's standing (`me`). Every question carries live `options` with `votes`/`pct` plus the caller's `myCall`/`myPoints`. |
| POST | `/api/matches/:id/crowd/:questionId/call` | Auth. `{ optionId }` → `{ question }`. 409 codes: `QUESTION_CLOSED` (over ended or game moved on), `ALREADY_CALLED`; 404 `QUESTION_NOT_FOUND`; 429 `RATE_LIMITED`. |
| GET | `/api/matches/:id/leaderboard` | Ranked crowd-call totals with correct/close call counts. |
| POST | `/api/matches/:id/chat` | Auth. `{ text }` → `{ message }` (201). 422 `MODERATION_BLOCKED`, 429 `RATE_LIMITED`. |
| GET | `/api/matches/:id/chat` | Last 50 chat messages. |
| POST | `/api/matches/:id/ask` | `{ question }` → `{ answer, engine, toolsUsed, tookMs }`. Auth optional (per-user or per-IP rate limit). |
| POST | `/api/matches/:id/simulate` | Admin. `{ action: "start" \| "stop" \| "step" }`. |
| POST | `/api/rooms` | Auth. `{ name?, matchId? }` → `{ room, viewer: "host" }` (201). |
| GET | `/api/rooms` | Auth. Rooms the caller hosts or has joined, with pending request counts for hosts. |
| GET | `/api/rooms/:code` | Access check. `viewer` is `anonymous`, `none`, `pending`, `declined`, `member` or `host`. Members/messages are only included for admitted callers and pending requests only for the host. Closed rooms return 410 `ROOM_CLOSED`. |
| POST | `/api/rooms/:code/request` | Auth. Ask the host for entry (idempotent while pending; re-opens after a decline). Host is notified live. |
| POST | `/api/rooms/:code/requests/:requestId` | Host only. `{ action: "approve" \| "decline" }`. Approving adds the member and announces them to the room. |
| POST | `/api/rooms/:code/members/:userId/remove` | Host only. Revokes access, closes that member's room sockets and marks the request declined. |
| POST | `/api/rooms/:code/leave` | Auth member. Leaves the room; hosts end the room instead (409 `HOST_CANNOT_LEAVE`). |
| POST | `/api/rooms/:code/close` | Host only. Ends the room and closes all room sockets. |
| POST | `/api/rooms/:code/ticket` | Auth member only. One-time 90-second ticket for the private room WebSocket. |
| GET / POST | `/api/rooms/:code/messages` | Auth member only. Room chat history / `{ text }` (201). Same AI moderation and 5-per-10s rate limit as fan chat; non-members get 403 `NOT_A_MEMBER`. |

### WebSocket

`GET /ws?matchId=demo&since=<lastSeq>` (upgrade).

Frame types sent by the server:

- `state` — full snapshot on connect (match, live, upcomingOver, scorecard, recentBalls, leaderboard, progress).
- `ball` — `{ type: "ball", seq, matchId, label, runs, isWicket, score: { runs, wickets, legalBalls, overs, target }, commentary?, emittedAt, live, scorecard, progress }`
  with a strictly increasing integer `seq`.
- `commentary` — `{ type: "commentary", seq, text, engine }` when the AI line for a ball is ready.
- `chat` — `{ type: "chat", message }`.
- `crowd_update` — `{ questionId, scoredCalls? }` whenever a call is locked or a question is settled; clients refetch `/crowd`.
- `over_end` — `{ label, runs, question, correctOption, resultLabel, scoredCount, inningsEnded }`; `leaderboard` follows.
- `innings_end`, `innings_summary` — innings boundary scorecard and the AI summary payload.
- `simulation`, `synced`, `pong`, `error`.

Closing and reopening the socket with `since=<highest seq you rendered>` replays everything you missed. The client
(`web/src/lib/useMatchStream.ts`) keeps the last seq, auto-reconnects with exponential backoff (0.5s → 4s), shows a
"catching up" state until `synced`, deduplicates by `seq`, and ignores duplicates or late replay frames.

**Watch party rooms** use `/ws?room=<code>&ticket=<one-time-ticket>`. The ticket is issued only to an admitted member
or the host, stored in Redis (memory fallback) for 90 seconds and consumed on upgrade, so it cannot be replayed and the
room socket never carries public match traffic. On connect the server sends `room_state` (room, members, online IDs,
last 100 messages, and pending requests for the host only) and then pushes:

- `room_message` — `{ message }` from the private room chat.
- `room_request` / `room_request_resolved` — host-only door events for pending requests.
- `room_member_joined` / `room_member_left` — membership changes visible to the room.
- `room_presence` — `{ onlineUserIds }` whenever someone connects or disconnects.
- `room_typing` — throttled typing indicator relayed to the other members.
- `room_access_revoked`, `room_closed` — the server also closes the affected sockets (4403 / 4410).

### Scoring and match format

- Demo match: Mumbai Meteors vs Chennai Chargers, 5 overs and 5 wickets per innings, 2 innings, then the loop restarts.
- A ball is a legal delivery unless it is a wide or no-ball; overs are displayed from legal balls only (`3.4`).
- Over prediction scoring: the upcoming over's runs (`0-5` / `6-10` / `11+`) are called before its first ball; +10 for the exact bucket, +3 for an adjacent one (`0-5↔6-10↔11+`), 0 otherwise. Predictions lock when the over starts and settle when it ends.
- Crowd call scoring: +10 for the correct answer; on bucket questions (`over-runs`, `dot-balls`) +3 for one option away, otherwise 0. The question for an over is `spotlightKindFor(cycle, innings, over)` — deterministic, so every server instance agrees without coordination.
- Both games feed the same leaderboard: the union of live predictions, live crowd calls and the lifetime totals folded into `fan_scores`.
- Every finished loop is archived as a game. Innings rows, AI summaries and highlights are kept for every game; ball-by-ball
  data is kept for the most recent `ARCHIVE_BALL_CYCLES` (default 30) completed games, so older archive entries show final
  scores and summaries without a full scorecard.

---

## Architecture

One deployable Node process contains the HTTP layer, the WebSocket hub, the ball simulator and the domain modules.
The browser is a React 19 single-page app (Vite + Tailwind CSS v4) in the Floodlights night-broadcast theme that reads
REST and holds a single match WebSocket; PostgreSQL is the source of truth and Redis is the optional
coordination/fan-out layer. The identical diagram is embedded in
[`docs/PROJECT_REFERENCE.md`](docs/PROJECT_REFERENCE.md#3-architecture-at-a-glance) next to the file-by-file detail; the smaller
context, container, sequence, ER and frontend views live in [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

```mermaid
flowchart LR
  subgraph BROWSER["Browser — React 19 SPA (web/src) · Vite + Tailwind v4 · Floodlights theme"]
    direction TB
    ROUTES["Hash routes<br/>#/ Match centre · #/live · #/party · #/room/:code · #/archive/:game"]
    PAGES["Pages<br/>MatchCentre · LiveMatchPage · PartyHub · RoomPage · ArchiveGame"]
    UI["Feature UI<br/>Scoreboard + MomentPopup · NextOverPanel · CrowdCallPanel · MatchForecast · LiveStats · AskPanel · ChatPanel<br/>Leaderboard · AdminPanel · ScorecardPanel · SquadsPanel · OversPanel · HighlightsPanel · BallFeed · ReplayPanel · InningsBreakdown<br/>RoomChat · PlayerStatsDialog · SummaryDialog · OverToast · Header · Panel · AuthModal · ScorePipHost · AlertToasts"]
    CLIENT["Client state & platform<br/>useMatchStream (WS reducer + reconnect replay) · useRoom · useRoute · useMatchData / useArchive resource hooks · useMatchMoment (four / six / wicket popup)<br/>AuthProvider · api.ts · usePictureInPicture · useMatchAlerts · useRoomWatch · watchRoom · alertSound · notify + sw.js"]
    ROUTES --> PAGES --> UI --> CLIENT
  end

  subgraph SERVER["Node 24 — Fastify 5 modular monolith (server/) · 1..N stateless instances behind nginx"]
    direction TB
    HTTP["HTTP layer<br/>index.ts: boot + graceful shutdown<br/>app.ts: serves web/dist (UI bundle + public assets), security headers, SPA fallback, error envelope<br/>routes.ts: REST /api/* + Zod validation + auth/role guards"]
    WS["Real-time hub — ws.ts<br/>/ws match sockets: snapshot, since-replay, live fan-out<br/>/ws room sockets: one-time ticket, presence, typing, door events"]
    SIM["Simulator — simulator.ts<br/>Redis leader lease (one bowler) · 2.5 s ball loop<br/>one advisory-locked Postgres transaction per delivery"]
    DOMAIN["Domain modules<br/>cricket.ts · teams.ts · state.ts · predictions.ts · crowd.ts · facts.ts · players.ts · progress.ts · forecast.ts<br/>archive.ts · retention.ts · rooms.ts · ai.ts · insight.ts · moderation.ts<br/>auth.ts · ratelimit.ts · bus.ts · redis.ts · seed.ts · config.ts · types.ts"]
    PERSIST["Persistence — db.ts: pg Pool, query / first / tx / advisoryLock, migrate()<br/>schema.ts: SCHEMA_SQL + LEGACY_MIGRATION_SQL + POST_MIGRATION_SQL"]
    HTTP --> DOMAIN
    WS --> DOMAIN
    SIM --> DOMAIN
    DOMAIN --> PERSIST
  end

  DB[("PostgreSQL — source of truth<br/>users · matches · innings · balls · predictions<br/>crowd_questions · crowd_calls · fan_scores<br/>chat_messages · rooms · room_members<br/>room_join_requests · room_messages")]
  REDIS[("Redis — optional nervous system<br/>krikbuzz:events pub/sub · krikbuzz:simulator:leader lease + krikbuzz:simulator:control<br/>room tickets (krik:room:ticket:*, 90 s) · rate-limit windows (krik:rl:*)")]
  LLM["Optional LLM provider<br/>AI Gateway · OpenAI-compatible · Neon AI GW<br/>grounded guard: answers rejected unless numbers match SQL evidence, else local engine"]

  CLIENT -- "HTTPS /api/* + WSS /ws" --> HTTP
  CLIENT -- WSS --> WS
  PERSIST -- "parameterised SQL" --> DB
  SIM -- "publishes ball, crowd_update, over_end, leaderboard, innings_end" --> REDIS
  WS -- "subscribes krikbuzz:events" --> REDIS
  DOMAIN -.->|"grounded prompts and tool calls"| LLM
  LLM -.->|"tool results from SQL"| DB
```

**How to read it**

- **One ball's life:** the leader simulator opens one Postgres transaction under
  `pg_advisory_xact_lock('match:demo')`, writes the ball + match/innings state + settles the over's predictions and crowd calls, commits,
  then publishes a `ball` event (with `live`, `scorecard` and `progress` already attached). Redis fans the event out
  to every instance; the WebSocket hub writes it to each connected fan. Commentary and the innings summary are
  generated asynchronously and pushed later as separate frames.
- **Client shell and live moments:** `web/src/App.tsx` owns the match stream and mounts the hash-routed pages, the
  modal/overlay layer (`AuthModal`, `SummaryDialog`, `OverToast`, `ScorePipHost`, `AlertToasts`) and the
  Picture-in-Picture/alerts hooks. `Scoreboard` (live page) and `MatchCentre` (home) both feed the newest balls to
  `useMatchMoment`, which raises a ~2.1 s `MomentPopup` over the stadium hero for a four, six or wicket and ignores
  replayed history by `seq`.
- **Theme and assets:** all colour, font and animation tokens live in `web/src/styles.css` (`@theme`: dark pitch
  greens, floodlight yellow primary, coral accent; Barlow Condensed display + Manrope body). Fastify serves the
  Vite build from `web/dist`, which includes the `public/` assets copied at build time (`stadium-night.jpg`,
  `icon.svg`, `manifest.webmanifest`, `sw.js`).
- **Reconnect:** a fan dials `/ws?matchId=demo&since=<lastSeq>`; the hub sends a state snapshot, replays missed balls
  in `seq` order from Postgres while buffering live frames, then flushes and sends `synced`.
- **Predictions:** `POST /api/matches/:id/predictions` runs under the simulator's per-match advisory lock and only
  accepts the upcoming over, so it locks the instant the over's first ball commits. Bucket points (+10 / +3) are
  written in that over's final-ball transaction alongside the crowd-call settlement.
- **Crowd calls:** the question kind is a pure function of `(cycle, innings, over)`, so any instance can create the
  over's question without coordination. Calls are inserted only while the question is `open`; settlement happens in
  the over's final-ball transaction.
- **Watch parties:** membership rows are the authorisation source. Admitted users get a one-time 90-second ticket for
  a separate room WebSocket (`/ws?room=<code>&ticket=...`), fully isolated from the public match feed.
- **AI:** every answer/summary is generated from SQL-backed tool results; a post-check rejects any number that does
  not appear in the evidence, and the deterministic local engine answers instead. Missing Redis or AI credentials
  degrades gracefully rather than breaking a feature.
- **Scale-out:** `docker-compose.yml` + `deploy/nginx.conf` run two app instances behind nginx; Redis pub/sub
  distributes events and a Redis lease elects one simulator.

Data integrity: the simulator writes a ball, the match row, the innings row and any crowd-call points inside one
transaction guarded by `pg_advisory_xact_lock('match:demo')`. A call is only accepted while its question is open and
before the over's final ball commits (the unique primary key `(question_id, user_id)` blocks duplicates), and the
question is settled in that same final-ball transaction. `seq` comes from a durable `matches.last_seq` counter and is
unique per match, so pruning old balls never breaks ordering.

The full repository map, module contracts, rate limits and extension guide live in
[`docs/PROJECT_REFERENCE.md`](docs/PROJECT_REFERENCE.md); `docs/ARCHITECTURE.md` keeps the HLD/LLD narrative.

---

## Tests, smoke and load checks

```bash
pnpm test                                  # 53 specs; boots its own app instance on an ephemeral port
pnpm smoke                                 # 8-step check against a running server (default :3000)
CLIENTS=50 BALLS=4 pnpm loadtest           # 50 WebSocket fans, per-ball fan-out latency
```

Results in this workspace (10 files, 53 specs in `tests/`; rerun the commands above for a fresh result on the current
database):

- `pnpm test`: 10 files, **53 passed** — includes reconnect replay ordering, 50-client fan-out inside 1 second,
  upcoming-over prediction lock/duplicate rejection/scoring/leaderboard, crowd question rotation + call lock/scoring,
  chat 422/429, grounded ask + refusal, role enforcement, auth/token tests.
- `pnpm smoke`: **8/8 passed** against the preview server (previously recorded).
- `CLIENTS=50 BALLS=4 pnpm loadtest`: 50/50 clients received every watched ball, **0 missed**, max fan-out spread
  **1 ms** for live deliveries, ball interval 2.5s (previously recorded).

The load test and the realtime specs only measure balls that land after every client has synced, so handshake replay
is not mistaken for live fan-out.

---

## Scaling to two instances (G1)

```bash
docker compose up --build --scale app1=1 --scale app2=1
# UI + API + WebSocket: http://localhost:8080
```

The compose file runs Postgres, Redis, two identical app containers and nginx (WebSocket upgrade headers configured).
Both containers subscribe to `krikbuzz:events`; whichever holds the Redis leader lease bowls, publishes to Redis, and
every instance fans out to its own sockets — so a fan connected to `app1` receives a ball bowled by `app2` and a
reconnect to either instance replays missed balls from Postgres. The lease TTL is 4s with a 1s refresh, so a dead
leader is replaced automatically. Chat rate limits use Redis keys shared by both instances.

### What breaks first at 100,000 fans

1. **Redis pub/sub becomes a broadcast amplifier** — one ball is delivered to every app instance, which then writes
   to each of its sockets. With 100k fans on ~20 app pods that is fine for frequency (one ball every 2.5s) but the
   single `krikbuzz:events` channel and each instance's event loop are the first hot spot; mitigation is sharding the
   channel per match (room ids already exist) and using Redis Cluster/streams plus horizontal hub pods.
2. **Slow consumers and socket memory** — each connection buffers frames. The hub already terminates clients above a
   4 MB `bufferedAmount`, pings every 25s and drops non-responding clients; at 100k scale you move WebSocket
   termination to edge/regional hubs and keep this process for state only.
3. **Connection fan-in / file descriptors and TLS** — handled by terminating sockets at edge nodes and routing
   per-match subscriptions.
4. **Reconnect storm after an outage** — clients jittered backoff; replay requests are `seq > since` reads against
   Postgres. Add an index-backed bounded replay (already capped at 2000 balls) and cache the latest snapshot per
   match so connection handshakes don't each run three queries.
5. **Database writes** aren't the limit here (one ball per 2.5s) but chat at 100k fans is — rate limits per user keep
   it linear in active chatters; move chat to its own write-behind queue if it grows.

---

## Walkthrough answers

- **How does a reconnecting fan get missed balls?** The client keeps the highest `seq` it rendered and dials
  `/ws?matchId=demo&since=<seq>`. The server sends a state snapshot, queries `balls WHERE seq > since ORDER BY seq ASC`
  (up to 2000), streams them in order while buffering any live frames that arrive during replay, flushes the buffer
  deduplicated by `seq`, then sends `synced`. The client also merges REST history and dedupes by `seq`.
- **How do you stop the AI from inventing stats?** Every answer and summary is generated from tool output backed by
  parameterised SQL for this match. The answer is post-checked: every number must exist in the tool evidence, otherwise
  the response falls back to the deterministic local engine. Out-of-scope questions get a fixed refusal. Commentary only
  sees the single ball's data.
- **What breaks first at 100,000 fans?** Redis pub/sub fan-out amplification and per-connection buffering, then edge
  connection limits; see above for mitigations.

---

## Environment variables

The committed [`.env.example`](.env.example) lists every variable with safe defaults; copy it to `.env` and fill in what
you need. Only `DATABASE_URL` is required.

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | Postgres connection string (required). |
| `AUTH_SECRET` | HMAC secret for bearer tokens (required in production; random 32+ bytes). |
| `REDIS_URL` | Redis for pub/sub, leader lease, rate limits (optional single-instance fallback). |
| `PORT`, `HOST`, `SIM_INTERVAL_MS` | Server tuning; simulator interval is clamped to ≥ 1000ms (default 2500ms). |
| `PUBLIC_APP_URL` (or `APP_URL`) | Public origin used to build watch-party invite links; unset uses the current origin. |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_NAME` | Seeded admin account. |
| `ARCHIVE_BALL_CYCLES` (30), `ARCHIVE_GAME_LIMIT` (200), `CHAT_KEEP_MESSAGES` (500), `ROOM_RETENTION_HOURS` (48) | Storage retention bounds for the looping demo match. |
| `AI_PROVIDER`, `AI_GATEWAY_API_KEY` / `VERCEL_OIDC_TOKEN`, `AI_BASE_URL` + `AI_API_KEY`, `NEON_AI_GATEWAY_BASE_URL` + `NEON_AI_GATEWAY_TOKEN`, `AI_MODEL_FAST`, `AI_MODEL_ASK`, `AI_RETRY_MS`, `AI_COMMENTARY_TIMEOUT_MS` | Optional LLM configuration; falls back to the local grounded engine. `AI_PROVIDER` accepts `auto`, `gateway`, `neon`, `openai-compatible`/`generic`, `local`/`off`/`none`. |

Security headers on every response: `X-Content-Type-Options: nosniff`, `Referrer-Policy:
strict-origin-when-cross-origin`, `X-Frame-Options: SAMEORIGIN`, `Permissions-Policy: camera=(), microphone=(),
geolocation=()`, and a conservative `Content-Security-Policy-Report-Only` starter policy (tighten and enforce after
reviewing reports on the deployed origin).
