# Krikbuzz Live — Complete Project Reference

> **Scope:** every part of this repository — product behaviour, architecture, data model, server modules, REST and
> WebSocket contracts, AI grounding, client application, styling, build, deploy and tests.
> **Verification:** written by reading the source on branch `v0/match-archive`, including the restored over-predictions
> contract (`predictions.ts`). Where this document and older prose disagree, this document reflects the code.
> **Companions:** [`README.md`](../README.md) (overview + the single architecture diagram) and
> [`docs/ARCHITECTURE.md`](./ARCHITECTURE.md) (HLD + LLD narrative).

---

## Contents

1. [What Krikbuzz Live is](#1-what-krikbuzz-live-is)
2. [Technology stack](#2-technology-stack)
3. [Architecture at a glance](#3-architecture-at-a-glance)
4. [Repository map](#4-repository-map)
5. [Server internals](#5-server-internals)
6. [REST API reference](#6-rest-api-reference)
7. [WebSocket protocol](#7-websocket-protocol)
8. [Client application](#8-client-application)
9. [Build, run and deploy](#9-build-run-and-deploy)
10. [Tests, smoke and load checks](#10-tests-smoke-and-load-checks)
11. [Operational characteristics and caveats](#11-operational-characteristics-and-caveats)
12. [Extension guide](#12-extension-guide)
- [Appendix A — Error codes](#appendix-a--error-codes)
- [Appendix B — Environment variables](#appendix-b--environment-variables)
- [Appendix C — Client storage keys](#appendix-c--client-storage-keys)

---

## 1. What Krikbuzz Live is

Krikbuzz Live is a real-time cricket "second screen". A single demo T20 match loops forever (Mumbai Meteors vs Chennai
Chargers, 5 overs and 5 wickets per innings, one ball every 2.5 seconds by default). Fans watch a live scoreboard pushed
over WebSocket, predict the runs bucket of the upcoming over, answer a rotating crowd question each over for leaderboard
points, chat in a moderated room, ask grounded AI questions about stored match data, join invite-only watch parties, and
browse an archive of every finished game with scorecards, replays and AI summaries.

### Feature inventory (implemented in code)

| Area | Implementation |
| --- | --- |
| Auth & roles | Email/password signup + login; scrypt password hashes; self-signed HS256 JWT bearer tokens (7-day expiry); `fan` and `admin` roles enforced server-side. Seeded admin account. |
| Live ball-by-ball feed | Every delivery persisted in `balls` with a monotonic `seq`; legal-ball-only overs; runs, wickets, extras, CRR/RRR computed from match state; full snapshot + recent balls + scorecard pushed on connect and on every ball. |
| Realtime | `ws` hub on `/ws?matchId=demo&since=<seq>`: snapshot, ordered replay of missed balls, buffered live frames during replay, `synced` marker, 25 s ping/pong, 4 MB backpressure termination, Redis pub/sub fan-out across instances or in-process bus. |
| Over predictions (contract) | `POST /api/matches/:id/predictions { innings, over, bucket }` accepts `bucket` ∈ `0-5` / `6-10` / `11+` for the upcoming over only, under the simulator's per-match advisory lock (locked when the over starts → `409 WRONG_OVER`), one prediction per fan per over (`409 ALREADY_PREDICTED`), scored in the final-ball transaction (+10 exact, +3 adjacent), shown in the **Predict the next over** panel and counted on the live leaderboard. |
| Call it with the crowd | One deterministic question per over from a six-kind rotating bank plus a game-winner question. Live crowd split bars, one call per fan per question, points (+10 exact, +3 adjacent on bucket questions) settled in the final-ball transaction, recent settled results, fan standing, all-time leaderboard. |
| Match forecast | 2000-sample seeded Monte Carlo simulation of the rest of the innings (modelled on stored ball distribution) → win probability, projected total/range, plain-English headline. |
| Match pulse analytics | Score worm (2nd innings vs 1st), run-rate chart (CRR for both innings + required rate), par-score comparison, projected/RRR chips. Rebuilt on every ball and shipped in the `ball` event. |
| Fan chat | Authenticated chat in `chat_messages`, fanned out live; 5 messages per 10 s per fan per match (HTTP 429 + `Retry-After`); rule layer first, then AI model moderation; blocked messages return 422. |
| AI commentary & Q&A | One commentary line per ball from that ball's facts only, persisted and pushed asynchronously. "Ask the match" uses 12 read-only SQL-backed tools and rejects answers containing numbers absent from evidence. Innings end produces a 3-highlight AI summary. Every AI feature has a deterministic local fallback. |
| Scorecard, squads & player profiles | Live two-innings scorecard, both squads with tournament totals, clickable player dialog with batting/bowling career stats across retained games and recent innings/spells. |
| Match archive | Every completed cycle is a game. Home hub shows the live card, a series ledger (wins, ties, highest total, average first innings, streak) and finished games grouped by day. Game pages show result, innings breakdown (over bars, fall of wickets, scorecard), replay player, honours and player of the match; older games remain readable as score summary + AI summary. |
| Watch parties | Authenticated users create private rooms, share invite links, approve/decline join requests live, see presence/members, remove members, end rooms, and use a private moderated rate-limited room chat with typing indicators over a separate one-time-ticket WebSocket. |
| Picture-in-Picture score widget | On tab hide, a Document Picture-in-Picture window shows a live score widget (over chips, batters/bowler, chase equation, room message banner) with per-section preferences; closes on tab return. |
| Alerts & notifications | Synthesized WebAudio sounds for four/six/wicket/message, browser Notifications with click-through (service worker fallback), in-app toasts for room messages, background "watched room" listener for one room. |
| PWA shell | Web manifest (`standalone`, theme `#04130f`), notification-click service worker, mobile meta tags. |
| Product quality | Mobile-first responsive layout, skeletons, empty/error states with retry, connection status pill, keyboard-accessible tablists/dialogs, focus rings, ARIA roles/labels/live regions, reduced-motion support. |
| Scale-out | Redis leader lease elects one simulator; all instances fan out events from pub/sub; nginx + Docker Compose run two app instances. |

---

## 2. Technology stack

| Layer | Technology (from `package.json`) |
| --- | --- |
| Client | React 19, React DOM 19, Vite 8, Tailwind CSS v4 (`@tailwindcss/vite`), TypeScript 5.7, `lucide-react` icons, `clsx` + `tailwind-merge` (`cn`), `tw-animate-css` |
| Server | Node 24, Fastify 5 (`@fastify/static`), `ws` 8, TypeScript run with `tsx`, `zod` 4 validation, `pg` 8 |
| Data | PostgreSQL (compatible with Neon), Redis via `ioredis` (optional locally — in-process bus, memory tickets and memory rate limits) |
| AI | Vercel AI SDK (`ai` 7, `@ai-sdk/openai-compatible`): Vercel AI Gateway, any OpenAI-compatible endpoint, or Neon AI Gateway; deterministic local engine fallback |
| Tests & ops | Vitest, custom smoke and WebSocket load-test scripts, Docker + Docker Compose + nginx |

Scripts (`package.json`):

| Script | Command |
| --- | --- |
| `dev` | `tsx watch server/index.ts` |
| `dev:web` | `vite` (port 5173, proxies `/api` and `/ws` to `localhost:3000`) |
| `build:web` | `vite build` → `web/dist` |
| `build` | `vite build && tsc -p tsconfig.json --noEmit` |
| `typecheck` | `tsc -p tsconfig.json --noEmit` |
| `start` | `tsx server/index.ts` |
| `preview` | `vite build && tsx server/index.ts` |
| `test` | `vitest run --fileParallelism=false` |
| `loadtest` | `tsx server/scripts/loadtest.ts` |
| `smoke` | `tsx server/scripts/smoke.ts` |

Module system: ESM (`"type": "module"`), `moduleResolution: "bundler"`, `jsx: "react-jsx"`, strict TypeScript.

---

## 3. Architecture at a glance

The same single diagram is embedded verbatim in the README. It shows one deployable Node process (Fastify HTTP +
WebSocket hub + ball simulator + domain modules + the `db.ts` / `schema.ts` persistence layer) serving a React SPA,
backed by PostgreSQL as the source of truth, Redis as the optional coordination/fan-out layer, and an optional
grounded AI provider. The smaller HLD/LLD views (context, container, sequence, ER, frontend) live in
[`ARCHITECTURE.md`](./ARCHITECTURE.md).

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

### Design principles visible in the code

1. **Modular monolith.** One Node process contains HTTP, WebSocket hub, simulator and domain modules. Each concern is
   a focused `server/*.ts` module.
2. **Server authoritative.** The client never computes cricket truth or points. Runs, wickets, overs, question
   answers, points and rankings come from stored rows on the server.
3. **Postgres is the source of truth; Redis is the nervous system.** Every state transition commits in Postgres
   first. Redis carries pub/sub fan-out, the simulator leader lease/control channel, room tickets and rate-limit
   windows — and everything degrades gracefully without it on a single instance.
4. **One serialized transaction per ball.** Ball write, innings/match update, crowd-call settlement, winner-question
   settlement and the retention sweep share one transaction guarded by
   `pg_advisory_xact_lock(hashtext('match:demo')::bigint)`.
5. **Event-driven client.** After the initial snapshot the UI is a reducer over WebSocket frames, deduplicated by
   `seq` and replayable after reconnect.
6. **Deterministic game rules.** The over's question kind is a pure function of `(cycle, innings, over)`, so every
   instance agrees without coordination.
7. **Grounded AI or no AI.** Prompt output is accepted only when its numbers exist in SQL-backed evidence; otherwise
   a deterministic local engine answers. Missing/crashing providers never break a feature.

---

## 4. Repository map

Every tracked source/doc/config file in the repo:

```
.dockerignore                Docker build exclusions (node_modules, web/dist, .next, .git, .env*, coverage)
.env.example                 Documented environment template
.gitignore                   Ignores node_modules, web/dist, .env*, coverage, *.tsbuildinfo, .vercel
Dockerfile                   node:24-alpine image: corepack, pnpm install, build:web, CMD pnpm start
docker-compose.yml           postgres 16 + redis 7 + app1 + app2 + nginx (8080:80)
package.json                 Scripts and dependencies
pnpm-lock.yaml               Lockfile
pnpm-workspace.yaml          pnpm workspace config (allowBuilds: esbuild)
tsconfig.json                Strict TS config covering server, web/src and tests
vite.config.ts               Vite root web/, publicDir public/, React + Tailwind plugins, build → web/dist,
                             dev proxy /api + /ws → localhost:3000
vitest.config.ts             Vitest include tests/**/*.test.ts, no file parallelism, 30 s tests / 45 s hooks
README.md                    Product overview, quick start, feature table, API table, architecture diagram
docs/ARCHITECTURE.md         HLD + LLD narrative with additional detailed diagrams
docs/PROJECT_REFERENCE.md    This document — complete code-verified reference
deploy/nginx.conf            Upgrade-aware reverse proxy: upstream app1:3000 + app2:3000, 3600 s read timeout
public/icon.svg              App icon
public/manifest.webmanifest  PWA manifest (standalone, start /#/live, theme #04130f)
public/sw.js                 Service worker: skipWaiting, clients.claim, notificationclick focus/navigate
```

### `server/` — backend modules

| File | Responsibility |
| --- | --- |
| `index.ts` | Entrypoint: `buildApp()`, listen, startup log, SIGINT/SIGTERM graceful shutdown with 8 s force-exit guard. |
| `app.ts` | `buildApp()`: config assert, seed + retention sweep, Fastify instance, security headers/CORS, error handler, Redis + bus + WS hub + simulator wiring, static `web/dist` serving with cache rules, SPA fallback, close hooks. |
| `config.ts` | Loads `.env.development.local`, `.env.local`, `.env` via `process.loadEnvFile`; exports `config`; `assertProductionConfig()`. |
| `db.ts` | `pg` pool (max `PG_POOL_MAX ?? 8`, 20 s idle, 10 s connect), `query`, `first`, `tx`, `advisoryLock`, `migrate`, `closePool`; int8 parsed to Number. |
| `schema.ts` | `LEGACY_MIGRATION_SQL`, `SCHEMA_SQL`, `POST_MIGRATION_SQL` — idempotent schema (including `predictions`) + legacy `polls` / over-instance-prediction migration. |
| `auth.ts` | scrypt password hash/verify, HS256 JWT sign/verify, `normalizeEmail`. |
| `seed.ts` | Idempotent admin user, demo match and opening innings seed. |
| `teams.ts` | Mumbai Meteors / Chennai Chargers rosters, demo match config, team helpers. |
| `cricket.ts` | Pure cricket maths: overs text, run/required rate, run buckets, ball labels, upcoming over, result string, weighted outcome model, fallback commentary, outcome summary. |
| `simulator.ts` | Leader lease, tick loop, control channel, serialized ball transaction, settlement of over/winner questions, retention trigger, event emission, async commentary + innings summary. |
| `predictions.ts` | Over-prediction engine: upcoming-over guard inside the ball lock, insert/duplicate handling, over-end scoring (+10/+3), stale settlement, prediction views. |
| `crowd.ts` | Call-it-with-the-crowd engine: question bank, rotation, seeding, resolution, scoring, stale sweep, tallies, views. |
| `state.ts` | `buildLive`, `serializeBall`, `buildState` snapshot. |
| `facts.ts` | Parameterised SQL read models: match rows, public match, scorecard, top scorers/bowlers, boundary leaders, player stats, recent/cycle/since balls, over facts, fall of wickets, partnership, leaderboard, recent chat, public innings. |
| `players.ts` | Squads with tournament summaries, player tournament profile, live two-innings scorecard. |
| `progress.ts` | Match pulse series: cumulative points per innings, run rates, 2nd-innings comparison. |
| `forecast.ts` | 2000-sample seeded Monte Carlo win probability and projection with a 64-entry cache. |
| `archive.ts` | Archive list, series ledger, archived game detail (scorecards, over groups, FoW, replay, honours, player of the match). |
| `retention.ts` | Bounded storage sweep with `fan_scores` folding and closed-room cleanup. |
| `rooms.ts` | Watch-party persistence, membership, join requests, decisions, messages, one-time WS tickets, public mappers. |
| `bus.ts` | `EventBus` interface, `RedisBus` (channel `krikbuzz:events`) and `MemoryBus`. |
| `ws.ts` | WebSocket upgrade router, match sockets (snapshot → replay → buffered flush → live), private room sockets, ping/pong, backpressure, presence, typing, revocation. |
| `ratelimit.ts` | Redis sliding-window limiter (Lua ZSET) with in-memory fallback; helpers for chat and ask. |
| `redis.ts` | Lazy ioredis client init/PING check, throttled error logger, close. |
| `moderation.ts` | Synchronous rule layer: leet-normalised profanity, slurs, threats, sexual terms, targeted insults, PII, links/spam. |
| `ai.ts` | Provider resolution, failure backoff, commentary, tool-based Ask with grounding check, innings summary, model moderation pass. |
| `insight.ts` | Deterministic local Q&A engine, innings facts + local summary, refusal constant, player lookup. |
| `types.ts` | Server row and scorecard types. |
| `scripts/smoke.ts` | 8-check live smoke test against a running server. |
| `scripts/loadtest.ts` | N WebSocket clients; measures per-ball fan-out spread and missed deliveries. |

### `web/` — client modules

```
web/index.html                 Title, meta description, viewport, theme-color, PWA meta, Google Fonts (Barlow Condensed + Manrope)
web/src/main.tsx               React root: StrictMode + AuthProvider + App; registers notification service worker
web/src/App.tsx                Shell: Header, hash-route switch, footer, AuthModal, SummaryDialog, OverToast,
                               ScorePipHost, AlertToasts, PiP visibility/media-session logic, document titles
web/src/types.ts               All shared API/event/domain client types
web/src/styles.css             Tailwind v4 import + @theme tokens + keyframes + base/utilities + reduced motion
web/src/lib/
  api.ts                       Typed fetch client, ApiError, token storage, MATCH_ID = 'demo', every endpoint method
  auth.tsx                     AuthProvider/useAuth: stored token → /api/auth/me validation, login/signup/logout
  useMatchStream.ts            Single reducer for match state + WebSocket lifecycle/reconnect/replay
  useMatchData.ts              useKeyedResource + useGameBalls, useLiveScorecard, useSquads, usePlayerStats,
                               useForecast, useCrowd, usePrediction
  useRoute.ts                  Hash router parse + scroll-to-top
  useMatchAlerts.ts            Ball/room alerts: sound + system notifications + toasts, preference persistence
  alertSound.ts                WebAudio synthesized alert tones (four/six/wicket/message) + unlock
  notify.ts                    Notification permission helpers, service worker registration, system notification
  usePictureInPicture.ts       Document Picture-in-Picture lifecycle, stylesheet/font copy, session guard
  useRoom.ts                   Watch-party phase machine, room WebSocket, actions, typing state
  useRoomWatch.ts              Background listener for the user's saved watched room → alert events
  watchRoom.ts                 localStorage-backed watched-room store + storage/custom event sync
  useArchive.ts                useArchive + useArchiveGame (loading/error/live/missing/ready)
  liveSummary.ts               Batter/bowler figures from scorecard with ball-log fallback, partnership, last wicket
  highlights.ts                Client-side highlights & milestones from balls, filters, over grouping
  format.ts                    Time/date/day formatting, team nicknames, initials, plural, ball tone/label helpers
  cn.ts                        clsx + tailwind-merge
web/src/components/
  Header.tsx                   Brand, connection pill, alert bell, auth controls, primary nav, live mini score,
                               catch-up banner; publishes --app-header-h CSS variable
  MatchCentre.tsx              Hub: live match card, series ledger, past games list with filters/day groups/paging
  LiveMatchPage.tsx            Live page: tabs, sticky score summary, 2-column live layout, player dialog host
  Scoreboard.tsx               Live score card, chase line, over chips, batting/bowling tables, last wicket
  MatchForecast.tsx            Monte Carlo forecast panel
  NextOverPanel.tsx            Predict the next over: runs buckets, locks at first ball, +10/+3, inline states
  CrowdCallPanel.tsx           Call it with the crowd: spotlight + winner questions, crowd bars, recent, standing
  LiveStats.tsx                Match pulse: worm chart, run-rate chart, comparison chips, sr-only data table
  AskPanel.tsx                 Ask-the-match thread UI with engine/tool/time metadata
  ChatPanel.tsx                Fan chat log/send with moderation/rate-limit error mapping
  Leaderboard.tsx              Top-10 crowd-call standings
  AdminPanel.tsx               Admin-only simulator start/pause/step controls
  ScorecardPanel.tsx           Live scorecard innings cards with clickable players
  SquadsPanel.tsx              Both squads with tournament summaries and live-role tags
  OversPanel.tsx               Over-by-over groups of the current game with ball chips
  HighlightsPanel.tsx          Filterable highlights feed built from balls
  BallFeed.tsx                 Ball-by-ball log with commentary, skeleton/error/empty states
  PlayerStatsDialog.tsx        Modal tournament profile (batting/bowling summaries + recent logs)
  SummaryDialog.tsx            Innings-end AI summary modal with up to three highlights
  OverToast.tsx                Bottom toast with the settled over result (auto-dismiss 6.5 s)
  ArchiveGame.tsx              Archived game page: result, replay, innings tabs, honours, nav older/newer
  InningsBreakdown.tsx         Archived innings: AI summary, scorecard, over bars, fall of wickets
  ReplayPanel.tsx              Replay player for archived balls (play/pause/restart/slider)
  PartyHub.tsx                 Watch-party landing: create room, your rooms list, how-it-works
  RoomPage.tsx                 Room state screens + admitted view: scoreboard, pulse, room chat, members, requests
  RoomChat.tsx                 Private room chat with typing indicator and connection status
  AuthModal.tsx                Sign in / create account dialog
  AlertToasts.tsx              Room message toasts with link + dismiss + 9 s auto-hide
  ScorePipHost.tsx             Portal-rendered Picture-in-Picture widget
  Panel.tsx                    Shared section card wrapper (eyebrow/title/icon/action)
```

Tests (`tests/`): `helpers.ts` plus 10 suites — see [section 10](#10-tests-smoke-and-load-checks).

---

## 5. Server internals

### 5.1 Boot and shutdown (`server/index.ts`, `server/app.ts`)

`buildApp(options)` performs, in order:

1. `assertProductionConfig()` — throws if `DATABASE_URL` is empty, or if `NODE_ENV=production` and the auth secret is
   still the default dev string.
2. `seedDatabase()` → `migrate()` (legacy → schema → post-migration), admin upsert, demo match/innings seed.
3. `runRetentionSweep(matchId, match.cycle)`.
4. Creates Fastify with `logger: false`, `trustProxy: true`, `bodyLimit: 64 * 1024`.
5. Registers an `onRequest` hook adding CORS + security headers and short-circuiting `OPTIONS` with 204.
6. Registers the global error handler.
7. `initRedis()` (optional), `createBus(redis)`, `new WsHub(bus)` + `hub.start(app.server)`,
   `createSimulator(bus, 'demo', { localStep })`, `registerRoutes(app, { bus, simulator })`.
8. If `web/dist/index.html` exists, registers `@fastify/static` at `/` with `wildcard: true`, `cacheControl: false`
   and custom cache headers.
9. Registers the not-found handler (SPA fallback for extension-less GETs).
10. Starts the simulator unless `options.startSimulator === false`.

`server/index.ts` listens on `HOST:PORT`, logs the ball interval and whether this instance is the simulator leader,
and handles `SIGINT`/`SIGTERM` by calling `bundle.close()` (stop simulator → close hub/WebSockets → close Fastify →
close bus/Redis/DB pool), forcing exit after 8 s.

`options` (`{ startSimulator?: boolean; localStep?: boolean }`) exists so tests can run with the loop off and step
balls synchronously through `POST /api/matches/:id/simulate`.

### 5.2 HTTP request pipeline

Every response gets:

| Header | Value |
| --- | --- |
| `Access-Control-Allow-Origin` | `*` |
| `Access-Control-Allow-Headers` | `Content-Type, Authorization` |
| `Access-Control-Allow-Methods` | `GET, POST, OPTIONS` |
| `X-Content-Type-Options` | `nosniff` |
| `Referrer-Policy` | `strict-origin-when-cross-origin` |
| `X-Frame-Options` | `SAMEORIGIN` |
| `Permissions-Policy` | `camera=(), microphone=(), geolocation=()` |
| `Content-Security-Policy-Report-Only` | `default-src 'self'; img-src 'self' data:; style-src 'self' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; script-src 'self'; connect-src 'self' ws: wss:` |

Notes: responses include an inline SVG favicon in `web/index.html` (data URI) and Google Fonts stylesheet; the CSP is
report-only (starter policy, not enforcing). CORS is a deliberate wildcard for the public demo API; no cookies are
used (Bearer tokens only).

**Error envelope** — `{ error: string, code?: string, ...extra }`. Server errors (`>= 500`) log the stack and return
`{ error: 'Internal server error', code: 'INTERNAL' }`. Routes throw `HttpError(statusCode, message, code, extra)`.
Zod failures become `400 VALIDATION` with the first issue path/message.

**Static/SPA serving** — when `web/dist` exists:

- Files under `web/dist/assets/` get `Cache-Control: public, max-age=31536000, immutable`.
- `.html` gets `Cache-Control: no-cache`.
- `/api/*` and `/ws/*` misses return JSON 404 `{ error: 'Not found', code: 'NOT_FOUND' }`.
- Other extension-less `GET` requests return `index.html` (no-cache) — the SPA uses hash routes, so this mostly
  serves `/`.
- If the bundle is not built, extension-less GETs return 503 text: `Krikbuzz UI bundle is not built yet. Run
  pnpm build:web and reload.`

### 5.3 Configuration (`server/config.ts`)

Config loads env files in order from `process.cwd()`: `.env.development.local`, `.env.local`, `.env` (missing/unreadable
files are ignored; platform-injected vars still apply).

| Setting | Env | Default / rule |
| --- | --- | --- |
| `port` | `PORT` | `3000` |
| `host` | `HOST` | `0.0.0.0` |
| `nodeEnv` | `NODE_ENV` | `development` |
| `databaseUrl` | `DATABASE_URL` | `''` (required by assert) |
| `redisUrl` | `REDIS_URL` | `undefined` → memory fallbacks |
| `authSecret` | `AUTH_SECRET` or `JWT_SECRET` | `krikbuzz-local-dev-secret-change-me` (rejected in production) |
| `tokenTtlSeconds` | fixed | `604800` (7 days) |
| `matchId` | fixed | `'demo'` |
| `ballIntervalMs` | `SIM_INTERVAL_MS` | `2500`, clamped to at least `1000` |
| `publicAppUrl` | `PUBLIC_APP_URL` or `APP_URL` | `''`, trailing slashes stripped |
| `archiveBallCycles` | `ARCHIVE_BALL_CYCLES` | `30` |
| `archiveGameLimit` | `ARCHIVE_GAME_LIMIT` | `200` |
| `chatKeepMessages` | `CHAT_KEEP_MESSAGES` | `500` |
| `roomRetentionHours` | `ROOM_RETENTION_HOURS` | `48` |
| `adminEmail` / `adminPassword` / `adminName` | `ADMIN_EMAIL` / `ADMIN_PASSWORD` / `ADMIN_NAME` | `admin@krikbuzz.dev` / `Admin@12345` / `Match Control` |
| `aiProvider` | `AI_PROVIDER` | `auto` (also: `gateway`, `neon`, `openai-compatible`/`generic`, `local`/`off`/`none`) |
| `modelFast` / `modelAsk` | `AI_MODEL_FAST` / `AI_MODEL_ASK` | `''` (provider defaults apply) |
| `chatWindowMs` / `chatMaxMessages` / `chatMaxLength` | fixed | `10000` / `5` / `400` |
| `askLimitPerMinute` | fixed | `60` |
| `aiRetryMs` | `AI_RETRY_MS` | `300000` (5 min) |
| `aiCommentaryTimeoutMs` | `AI_COMMENTARY_TIMEOUT_MS` | `2200` |
| pool size | `PG_POOL_MAX` (read in `db.ts`) | `8` |

### 5.4 Database access, schema and migrations (`db.ts`, `schema.ts`)

- `pg` type parser `20` (int8) → JS Number, so `COUNT(*)::int` and bigserial ids are numbers.
- Helpers: `query`, `first`, `tx` (BEGIN/COMMIT/ROLLBACK/release), `advisoryLock(client, key)` →
  `SELECT pg_advisory_xact_lock(hashtext($1)::bigint)`.
- `migrate()` runs three idempotent scripts every boot:
  1. `LEGACY_MIGRATION_SQL` — renames legacy `polls`/`poll_votes` to `crowd_questions`/`crowd_calls`; renames legacy
     `fan_scores.scored` → `calls_scored` and `first_prediction` → `first_call`; drops leftover legacy tables; if the
     retired `over_instances`-backed `predictions` shape is present (detected by its `over_instance_id` column), folds
     its rows into `fan_scores` and drops it; drops `over_instances`.
  2. `SCHEMA_SQL` — `CREATE TABLE/INDEX IF NOT EXISTS` for the full current schema, including the current
     `predictions` table.
  3. `POST_MIGRATION_SQL` — brings renamed tables to the current shape (adds `result_label`, `points`, `scored_at`,
     `match_id`; dedupes per-over questions; installs the kind CHECK constraint and partial unique indexes).

#### Tables

| Table | Columns (as in `SCHEMA_SQL`) | Constraints / indexes |
| --- | --- | --- |
| `users` | `id uuid PK default gen_random_uuid()`, `email text UNIQUE`, `name`, `password_hash`, `role text default 'fan' CHECK role IN ('fan','admin')`, `created_at` | email unique |
| `matches` | `id text PK`, `title`, `venue`, `team_a`, `team_b`, `overs_per_innings` (5), `wickets_per_innings` (5), `cycle` (1), `innings` (1), `over` (0), `balls_in_over`, `over_deliveries`, `legal_balls`, `runs`, `wickets`, `extras`, `target`, `last_result`, `last_seq` (0), `striker`, `non_striker`, `next_batter_index` (2), `simulation_enabled` (true), `status` ('live'), `updated_at` | One row per match (`demo`). Holds live cursor, score, durable `last_seq` and the shared pause switch. |
| `innings` | `id bigserial PK`, `match_id FK cascade`, `cycle`, `innings`, `batting_team`, `bowling_team`, `runs`, `wickets`, `legal_balls`, `extras`, `target`, `completed`, `summary`, `highlights jsonb`, `created_at`, `completed_at` | `UNIQUE (match_id, cycle, innings)` |
| `balls` | `id bigserial PK`, `match_id FK cascade`, `seq`, `cycle`, `innings`, `over`, `ball_in_over`, `legal`, `runs_bat`, `extras`, `extra_type`, `total_runs`, `is_wicket`, `wicket_type`, `batter`, `non_striker`, `bowler`, `label`, `score_runs`, `score_wickets`, `score_legal_balls`, `target`, `commentary`, `created_at` | `UNIQUE (match_id, seq)`; indexes `(match_id, seq)`, `(match_id, cycle, innings)`, `(match_id, batter)` |
| `crowd_questions` | `id bigserial PK`, `match_id FK cascade`, `cycle`, `innings default 0`, `over default 0`, `kind CHECK IN ('winner','over-runs','boundary','wicket','six','extra','dot-balls')`, `question`, `options jsonb`, `status CHECK open/closed`, `correct_option`, `result_label`, `created_at`, `closed_at` | index `(match_id, cycle)`; partial unique `(match_id, cycle) WHERE kind='winner'`; partial unique `(match_id, cycle, innings, over) WHERE kind <> 'winner'` |
| `crowd_calls` | `question_id FK cascade`, `match_id FK cascade`, `user_id FK cascade`, `option_id`, `points`, `scored_at`, `created_at` | `PRIMARY KEY (question_id, user_id)`; index `(match_id, user_id)` |
| `predictions` | `id bigserial PK`, `match_id FK cascade`, `user_id FK cascade`, `cycle`, `innings`, `over`, `bucket CHECK IN ('0-5','6-10','11+')`, `points`, `scored_at`, `created_at` | `UNIQUE (match_id, user_id, cycle, innings, over)`; indexes `(match_id, user_id)`, `(match_id, cycle, innings, over)` |
| `fan_scores` | `match_id FK`, `user_id FK`, `points`, `calls_scored`, `exact_hits`, `close_hits`, `first_call`, `updated_at` | `PRIMARY KEY (match_id, user_id)`; lifetime rolled totals written by retention only (crowd calls + predictions) |
| `chat_messages` | `id bigserial PK`, `match_id FK cascade`, `user_id FK cascade`, `user_name`, `text`, `created_at` | index `(match_id, id)` |
| `rooms` | `id bigserial PK`, `code text UNIQUE`, `match_id FK cascade`, `name`, `host_id FK cascade`, `created_at`, `closed_at` | index `(host_id)`; code generated as 12-char base64url |
| `room_members` | `room_id FK cascade`, `user_id FK cascade`, `user_name`, `role CHECK ('host','member')`, `joined_at` | `PRIMARY KEY (room_id, user_id)`; index `(user_id)` |
| `room_join_requests` | `id bigserial PK`, `room_id FK cascade`, `user_id FK cascade`, `user_name`, `status CHECK ('pending','approved','declined')`, `created_at`, `decided_at` | `UNIQUE (room_id, user_id)`; index `(room_id, status)` |
| `room_messages` | `id bigserial PK`, `room_id FK cascade`, `user_id FK cascade`, `user_name`, `text`, `created_at` | index `(room_id, id)` |

### 5.5 Match format, teams and the simulation engine (`teams.ts`, `cricket.ts`, `simulator.ts`)

**Teams (`teams.ts`)**

- Mumbai Meteors (short `MM`): batters Aarav Mehta, Rohan Iyer, Kabir Shah, Dev Malhotra, Arjun Nair, Vikram Rao,
  Ishaan Kapoor; bowlers Zaid Khan, Neel Verma, Omkar Patil, Farhan Ali, Yash Thakur.
- Chennai Chargers (short `CC`): batters Karthik Menon, Aditya Pillai, Surya Raman, Rahul Varma, Naveen Kumar,
  Ashwin Das, Pranav Joshi; bowlers Lakshan Roy, Manav Desai, Tejas Naik, Imran Sheikh, Nitin Reddy.
- Demo match: `id: 'demo'`, title `Meteors vs Chargers`, venue `Wankhede floodlights`, 5 overs, 5 wickets per innings,
  2 innings per game, then the cycle increments and the loop restarts.
- Innings 1: team A (Meteors) bats; innings 2: team B (Chargers) bats. Current bowler for an over is
  `bowlers[match.over % bowlers.length]`.

**Pure cricket maths (`cricket.ts`)**

| Function | Behaviour |
| --- | --- |
| `oversText(legalBalls)` | `floor(balls/6).balls%6`, e.g. `3.4` |
| `runRate(runs, legalBalls)` | `runs * 6 / legalBalls` (0 when no balls) |
| `requiredRate(runs, balls, target, oversPerInnings)` | `max(0, (target - runs) / ballsLeft) * 6`; null when no target or no balls left |
| `bucketForRuns(overRuns)` | `<=5 → '0-5'`, `<=10 → '6-10'`, else `'11+'` |
| `formatBallLabel(over, ballInOver, extraType)` | `${over}.${ballInOver}` plus `wd` / `nb` suffix |
| `computeUpcomingOver(match)` | Next over if the current one has no deliveries yet, else `over + 1`; null when past overs |
| `computeResult(teamA, teamB, target, runs, wickets, wicketsPerInnings)` | Chase won → `"<teamB> won by N wicket(s)"`; target-1 tie → `"Match tied"`; else `"<teamA> won by N run(s)"` |
| `rollOutcome(rng = Math.random)` | Weighted outcome table below |

Outcome distribution (`rollOutcome`):

| Outcome | Weight | Details |
| --- | --- | --- |
| `runs` | 0.898 | runs table: 0 → 0.305, 1 → 0.285, 2 → 0.115, 3 → 0.015, 4 → 0.135, 6 → 0.075 |
| `wicket` | 0.058 | types: caught 0.40, bowled 0.34, lbw 0.14, stumped 0.06, run out 0.06 |
| `wide` | 0.032 | 1 extra run, illegal delivery |
| `noball` | 0.012 | 1 extra run + runs off bat from `{0:0.35, 1:0.35, 2:0.10, 4:0.12, 6:0.08}` |

`fallbackCommentary(input)` generates a deterministic line from the ball's outcome and score (template chosen by
`seq`), never adding facts. `outcomeSummary(input)` produces phrases like `wicket (bowled)`, `wide, 1 run`,
`no ball, 2 runs`, `dot ball`, `4 runs`.

**Simulator (`simulator.ts`)**

- **Leader election:** Redis key `krikbuzz:simulator:leader`, value = per-process UUID, `PX 4000`, refreshed every
  1000 ms (`PEXPIRE` when owned; `SET NX` when not). Without Redis the instance is always leader. On stop, ownership is
  released with a compare-and-delete Lua script.
- **Control channel:** subscribes to `krikbuzz:simulator:control` on a duplicated Redis connection; message `step`
  triggers one forced ball on the leader. `step()` runs locally in single-instance/`localStep` mode or on the leader;
  otherwise it publishes `step`.
- **Tick loop:** first tick after `ballIntervalMs`; each tick bowls if `leader && !inFlight`, then schedules the next
  tick at `max(0, interval - elapsed)`. Timers are `unref()`ed. `inFlight` and a promise chain (`bowlChain`) keep
  bowls serialized.
- **`doBowlOnce(force)`** — one Postgres transaction:

```
BEGIN
  advisoryLock(client, 'match:demo')
  SELECT match FOR UPDATE
  if !simulation_enabled && !force -> return null (no-op)
  outcome = rollOutcome()
  striker, nonStriker, bowler, ballInOver = current state + 1
  apply outcome:
    wide   -> legal=false, extraType='wide', +1 extra
    noball -> legal=false, extraType='noball', +1 extra + runsBat (odd runs swap strike)
    wicket -> isWicket, wicketType, next_batter_index += 1, striker = roster[next_batter_index]
    runs   -> runsBat (odd runs swap strike)
  runs += totalRuns; extras += extraRuns
  if legal: legalBalls += 1, ballsInOver += 1
  overDeliveries += 1
  inningsEnded = wickets >= wicketsPerInnings
                 || legalBalls >= oversPerInnings * 6
                 || (innings === 2 && target != null && runs >= target)
  overEnded = inningsEnded || (legal && ballsInOver >= 6)
  seq = match.last_seq + 1
  INSERT balls (... score snapshot ...)
  UPDATE innings (current innings row: runs, wickets, legal_balls, extras, target, completed/at)
  compute result string when innings === 2
  if inningsEnded:
      reset over/score fields
      if innings === 1 -> next innings 2, target = runs + 1
      else -> next innings 1, cycle += 1, target = null, last_result = result
      INSERT next innings row ON CONFLICT DO NOTHING
  else if overEnded:
      over += 1, balls_in_over = 0, over_deliveries = 0, rotate strike
  UPDATE matches (cycle, innings, over, counters, score, target, last_result,
                  striker, non_striker, next_batter_index, last_seq = seq)
  if overEnded:
      overBalls = loadOverBalls(matchId, cycle, innings, match.over)   -- over just bowled
      overRuns = sum(total_runs)
      scoredPredictions = scoreOverPredictions(matchId, cycle, innings, match.over, overRuns) -- +10/+3
      overQuestions = scoreOverQuestions(...)                          -- settle + award points
  if game ended (inningsEnded && nextCycle > match.cycle):
      winnerQuestions = scoreWinnerQuestion(match, endedCycle, result)
      runRetentionSweep(matchId, nextCycle)                            -- inside the same tx
COMMIT
```

- **Event emission after commit (`emitBallEvents`):**

  1. Builds `live = buildLive(updatedMatch)`, plus `scorecard` (current cycle/innings with live players) and `progress`
     (match pulse) in parallel.
  2. Publishes the `ball` frame: serialized ball + `emittedAt`, `live`, `scorecard`, `progress`.
  3. Publishes `crowd_update` for each settled question (`questionId`, `scoredCalls`).
  4. If the over ended: publishes `over_end` (label `Over N`, over runs, settled question/correct option/result label,
     `scoredCount`, `scoredPredictions`, `inningsEnded`), then publishes `leaderboard` (reshuffled standings including
     prediction points).
  5. If the innings ended: publishes `innings_end` (innings scorecard, score, result), and asynchronously
     `publishInningsSummary` → `summarizeInnings` → stores `innings.summary/highlights` → publishes `innings_summary`.
  6. Asynchronously calls `commentate` with the single ball's facts; updates `balls.commentary` only where it is still
     null and publishes `commentary { seq, text, engine }` when the row was updated.

- `simulation_enabled` is the shared pause flag: admin `stop` sets it false (ticks become no-ops), `step` uses
  `force = true` to bowl one delivery anyway, `start` sets it true. The route also publishes a `simulation` frame.

### 5.6 Fan games — over predictions (`predictions.ts`) and Call it with the crowd (`crowd.ts`)

**Over predictions — the required contract**

- `computeUpcomingOver(match)` (in `cricket.ts`): `over = over_deliveries === 0 ? match.over : match.over + 1`; `null`
  when `over >= overs_per_innings`. So during an over the *next* over is open for predictions, and an over locks the
  instant its first delivery commits.
- `createPrediction(matchId, userId, { innings, over, bucket })` runs one transaction: `advisoryLock('match:demo')`
  (same lock as the ball writer) → `SELECT ... FOR UPDATE` → validate against `computeUpcomingOver` → insert with
  `ON CONFLICT (match_id, user_id, cycle, innings, over) DO NOTHING`. Outcomes: `match_not_found`, `no_upcoming_over`,
  `wrong_over` (over already started or not the upcoming one), `already_predicted`, or the public prediction.
- Scoring: `scoreOverPredictions(matchId, cycle, innings, over, overRuns, client)` runs inside the over's final-ball
  transaction. `correctBucket = bucketForRuns(overRuns)`; `points = 10` when `bucket = correctBucket`, `3` for an
  adjacent bucket (`0-5↔6-10`, `6-10↔0-5/11+`, `11+↔6-10`), else `0`; sets `scored_at = now()`; returns
  `{ correctBucket, scoredCalls }`. `scoredCalls` is folded into the `over_end` event's `scoredCount` and its own
  `scoredPredictions` field.
- `settleStalePredictions(match)` scores any unscored prediction whose `(cycle, innings, over)` the match has already
  passed (safety net after crashes); it never touches the upcoming or in-progress over. It runs on every prediction
  view read.
- Views: `getPredictionView` → `{ matchId, cycle, upcomingOver, buckets[{id,label,hint}], scoring, prediction }`;
  `getUserPredictions` → the caller's last 40 predictions (newest first). Rate limit: 60/min per fan per match
  (`krik:rl:predict:<userId>:<matchId>`).
- Leaderboard: `facts.getLeaderboard` unions `fan_scores` + live `crowd_calls` + live `predictions` (points,
  `calls_scored`, `exact_hits` = 10-point rows, `close_hits` = 3-point rows).

**Crowd game — question kinds and answers**

| Kind | Question template | Option ids → labels | Resolved from stored balls | Partial credit (+3) |
| --- | --- | --- | --- | --- |
| `over-runs` | How many runs will Over N produce? | `0-5` (Tight over), `6-10` (Steady), `11+` (Run fest) | `bucketForRuns(Σ total_runs)` | adjacent bucket: `0-5↔6-10`, `6-10↔11+` |
| `dot-balls` | How many dot balls in Over N? | `0-1`, `2-3`, `4+` | count of balls with `total_runs = 0` bucketed (`<=1`, `<=3`, else `4+`) | adjacent bucket |
| `boundary` | Will Over N include a boundary? | `yes`, `no` | any `runs_bat >= 4` | — |
| `six` | Will Over N produce a six? | `yes`, `no` | any `runs_bat === 6` | — |
| `wicket` | Will a wicket fall in Over N? | `yes`, `no` | any `is_wicket` | — |
| `extra` | Will Over N have a wide or no-ball? | `yes`, `no` | any `extra_type != null` | — |
| `winner` | Who wins Game N? | `a` team A, `tie`, `b` team B | result prefix mapped in `winnerOptionFromResult` | — |

**Rotation formula** — `spotlightKindFor(cycle, innings, over)`:

```
SPOTLIGHT_KINDS = ['over-runs','boundary','wicket','six','extra','dot-balls']
index = ((over + innings * 2 + cycle * 5) % 6 + 6) % 6
```

Consecutive overs differ by one index (so never repeat), a five-over innings uses five distinct kinds, and innings/game
offsets shift the window so the whole bank is used across games. The same pure function runs in the simulator, the API
and tests.

**Seeding** — `ensureQuestions(match)` inserts the current game's winner question (`innings = 0, over = 0`) and the
live over's question with `ON CONFLICT DO NOTHING`. `scoreOverQuestions` also creates-and-settles the over's
deterministic question if nobody opened the panel that over, so `recent` history is complete. `resolveStaleQuestions`
closes any question whose moment has passed (older over/innings/cycle), resolving from stored balls (or `last_result`
for the immediately previous game's winner question) — the safety net after restarts/deploys.

**Scoring**

- Constants: `CORRECT_POINTS = 10`, `CLOSE_POINTS = 3`.
- Settlement is a single round trip: close the question with `correct_option`, `result_label`, `closed_at`; update all
  unscored calls (`scored_at IS NULL`) setting `points = CASE WHEN option_id = correct THEN 10 WHEN option_id =
  ANY(partialOptions) THEN 3 ELSE 0 END`, `scored_at = now()`. It returns the scored user ids (count used in events).
- Calls are accepted only while `status = 'open'` AND the question is active for the match's current
  `(cycle, innings, over)` (winner: current cycle). The insert statement itself re-checks `status = 'open'` in a
  `INSERT ... SELECT ... WHERE` and uses `ON CONFLICT (question_id, user_id) DO NOTHING`; a conflict then re-reads
  status to distinguish `QUESTION_CLOSED` from `ALREADY_CALLED`.
- Every accepted call publishes `crowd_update { matchId, questionId, counts, totalCalls }` (the tally from
  `getQuestionTally`) so open panels refresh their splits.

**Reading the crowd — `GET /api/matches/:id/crowd` → `buildCrowd(match, userId)`**

1. `ensureQuestions` + `resolveStaleQuestions`.
2. Loads: winner question for the current cycle; spotlight question for the current over (non-winner); last 3 closed
   non-winner questions excluding the live over (ordered cycle desc, innings desc, over desc, id desc).
3. Aggregates option counts for all those question ids and the caller's own calls.
4. If authenticated, finds the caller's standing from `getLeaderboard(matchId, 200)`.

Response shape:

```
{
  matchId, cycle, innings, over,
  scoring: { correct: 10, close: 3 },
  spotlight: CrowdQuestionView,
  winner: CrowdQuestionView | null,
  recent: CrowdQuestionView[3],
  me: { rank, points, callsScored, exactHits, closeHits } | null
}
CrowdQuestionView = {
  id, kind, cycle, innings, over|null, question, status,
  options: [{ id, label, hint, votes, pct, isCorrect|null }],
  totalCalls, myCall, myPoints, myScored, correctOption, resultLabel
}
```

`isCorrect` and `correctOption`/`resultLabel` are null while the question is open; percentages are rounded.

**Leaderboard** — `getLeaderboard(matchId, limit)` unions lifetime `fan_scores` with live `crowd_calls` for the match,
sums points/calls/exact(10)/close(3)/first call, joins users and orders by `points DESC, exact_hits DESC, first_call
ASC NULLS LAST, name ASC`; ranks are the row index + 1.

**Concurrency guardrails**

- Duplicate calls: PK `(question_id, user_id)` + `ON CONFLICT DO NOTHING` → `409 ALREADY_CALLED`; the UI also blocks
  double clicks with a pending state.
- Late calls racing the final ball: ball transaction holds the advisory lock and flips `status = 'closed'` before
  commit; the call's guarded INSERT only succeeds while it observes `status = 'open'`. A call that loses the race gets
  `409 QUESTION_CLOSED`; a call that wins is scored by the settlement update only if its row committed before the
  settlement's `UPDATE ... WHERE scored_at IS NULL` (in practice the settlement runs inside the serialized ball tx and
  opens the next over's question immediately).
- Restart mid-over: deterministic seeding + `resolveStaleQuestions` reconstruct missing questions and settle past ones
  from stored balls.

### 5.7 Server-computed read models

**State snapshot (`state.ts`)** — `buildState(matchId)` returns:

```
{
  type: 'state', serverTime,
  match: publicMatch(match),        // id, title, venue, teams + shorts, format, cycle, innings,
                                    // status, simulationEnabled, battingTeam, bowlingTeam, lastResult
  live: buildLive(match),           // cycle, innings, over, ballsInOver, overDeliveries, legalBalls,
                                    // runs, wickets, extras, overs, runRate, target, requiredRate,
                                    // striker, nonStriker, bowler, battingTeam, bowlingTeam,
                                    // upcomingOver, simulationEnabled, lastResult
  upcomingOver: live.upcomingOver,
  scorecard: { batting[], bowling[] },
  recentBalls: [last 12 serialized balls ascending],
  leaderboard: [up to 50 entries],
  progress: MatchProgress
}
```

`buildScorecard` aggregates `balls` for the cycle/innings: batting grouped by batter ordered by first appearance
(runs = sum `runs_bat`, balls = legal or no-ball deliveries, fours/sixes, dismissal = max wicket type), bowling grouped
by bowler (legal balls, total runs, wickets excluding run-outs, wides, no-balls). For the live innings it adds zero
lines for the current striker/non-striker and current bowler if absent.

**Scorecard endpoint (`players.ts`)** — `GET /api/matches/:id/scorecard` returns
`{ matchId, cycle, currentInnings, oversPerInnings, wicketsPerInnings, innings: [...] }`. Innings 1 uses the live match
row while it is live, otherwise the stored `innings` row (falling back to ball totals). Each innings carries runs,
wickets, overs, extras, run rate, target, completed/current flags and the full `scorecard`.

**Squads and player profiles (`players.ts`)**

- `loadLogs(matchId)` aggregates all retained `balls` by `(cycle, innings, batter|bowler)` and reads games covered
  (distinct cycles, min/max cycle).
- `GET /api/matches/:id/squads` returns both static rosters with per-player tournament totals (matches, runs, balls
  faced, strike rate, fours, sixes, wickets, overs bowled, economy) and `liveRole` (`striker` / `nonStriker` /
  `bowler` / null), plus `gamesCovered`, `firstGame`, `lastGame`.
- `GET /api/matches/:id/players/:name` (exact roster name, max 60 chars) returns role, team, live role, matches,
  batting summary (innings, runs, balls, fours, sixes, fifties, hundreds, highest, outs, notOuts, strikeRate, average),
  bowling summary (innings, balls, overs, runs, wickets, wides, noBalls, economy, average, strikeRate, best figures,
  threeWicketHauls), and the five most recent batting/bowling logs. Unknown names → 404 `PLAYER_NOT_FOUND`.

**Progress / match pulse (`progress.ts`)** — For the current cycle: per-innings cumulative points
`[{runs, wickets, legalBalls}]` derived from each ball's stored score snapshot (deduped when unchanged, always starting
at 0/0/0 and ending at the live state), run rate, target, completed flag. In the second innings it adds
`comparison = { atBalls, firstRuns, firstWickets, secondRuns, secondWickets, diff }` where the first-innings par is
the last stored point whose `legalBalls <= second.legalBalls`. Shipped inside the `ball` event and in `buildState`.

**Forecast (`forecast.ts`)** — `GET /api/matches/:id/forecast`:

- Builds an outcome distribution from all stored balls for the match; if fewer than 24 balls exist it uses a fallback
  distribution matching the simulator weights.
- Seeds a `mulberry32` PRNG from an FNV-1a hash of the state key (`matchId:cycle:innings:runs:wickets:legalBalls:target`),
  so the same state yields the same numbers; caches up to 64 forecasts keyed by state.
- Runs `FORECAST_SAMPLES = 2000` simulations of the rest of the innings: in innings 1 it simulates the rest of the
  innings then a full chase of `first + 1`; in innings 2 it simulates the chase from the live state (stopping the
  moment the target is passed).
- Returns `winProbability { teamA, teamB }` (rounded percentages), `favourite` (`teamA`/`teamB`/`even` when within
  2 points), `projected { runs, low, high, ballsLeft, wicketsLeft, target }` (mean clamped to at least current runs;
  low/high are the 10th/90th percentiles), `headline` (generated English sentence with chase/defence cases),
  `samples`, `ballsObserved`, `updatedAt`.

**Archive and series ledger (`archive.ts`)**

- A game number is a match `cycle`. `listArchive(matchId, limit)` considers `cycle < match.cycle`, requires both
  innings rows, computes outcome via `computeResult`/score comparison (`winner`, `margin`, `result`, `target`),
  derives each innings' score line with run rate, AI summary and highlights, and flags `hasScorecard` when balls exist
  for that cycle. Games sort newest-first by `completedAt` (second innings completion/creation) then game number.
- Series ledger (`series`) is computed over **all** finished games (before the limit slice), chronological by game
  number: `gamesPlayed`, `teamAWins`, `teamBWins`, `ties`, `highestTotal` (runs, then fewer balls), `averageFirstInnings`,
  `streak { team, teamShort, length }` (winning streak ending at the latest game; ties reset it).
- `GET /api/matches/:id/archive/:game`:
  - `gameNumber === match.cycle` → `409 GAME_IS_LIVE` with `{ liveGameNumber }`.
  - Non-integer, `< 1`, `> cycle`, or missing innings → `404 GAME_NOT_FOUND`.
  - With ball data: both scorecards, fall of wickets, over-by-over summaries (runs, legal balls, wickets, deliveries,
    cumulative runs), every ball serialized for replay, top 5 scorers, top 5 bowlers, and a computed
    `playerOfTheMatch` using impact `runs + wickets * 25 + fours * 2 + sixes * 4` (tie-breaks runs, then name).
    Also `olderGame` (nearest retained lower completed cycle) and `newerGame`.
  - Without ball data (older than `ARCHIVE_BALL_CYCLES`): score lines, result and AI summary/highlights remain;
    scorecard/over/FoW/replay/honours are empty.

**Retention (`retention.ts`)** — `runRetentionSweep(matchId, currentCycle)` runs at boot and inside the game-end ball
transaction:

- Balls and crowd questions with `cycle < currentCycle - ARCHIVE_BALL_CYCLES` (default 30) are deleted (calls cascade
  with questions).
- For `cycle < currentCycle - max(ARCHIVE_GAME_LIMIT, ARCHIVE_BALL_CYCLES)` (default 200): first fold each user's
  scored `crowd_calls` for those questions into `fan_scores` (`ON CONFLICT` accumulates points, calls, exact/close
  hits, earliest first call), then delete `crowd_questions` (calls cascade) and `innings` for those cycles.
- Trims `chat_messages` to the latest `CHAT_KEEP_MESSAGES` (500) per match.
- Deletes closed rooms whose `closed_at` is older than `ROOM_RETENTION_HOURS` (48 h) (members/requests/messages
  cascade).

### 5.8 Real-time hub and event bus (`bus.ts`, `ws.ts`)

**Event bus** — `EventBus` has `publish(event)`, `subscribe(handler)` and `close()`.

- `MemoryBus` (no Redis): synchronous handler invocation.
- `RedisBus`: publishes JSON to channel `krikbuzz:events` through the shared publisher connection and subscribes on a
  duplicated connection (lazy connect, `maxRetriesPerRequest: null`). `createBus` waits 150 ms after constructing it
  so the subscriber is attached before the first ball is published.

**WebSocket upgrade router** — only pathname `/ws` is upgraded (`ws` `noServer: true`, `maxPayload: 32 KB`); any
other path is destroyed.

- Query `room` present → private room socket (`?room=<code>&ticket=<ticket>`).
- Otherwise match socket: `matchId` (default `demo`) and optional `since` (or `lastSeq`), digits up to 12.

**Match socket lifecycle**

1. Unknown match → `{ type: 'error', error: 'Unknown match' }`, close `4404`.
2. Client registered in `rooms.get(matchId)` with `lastSentSeq = since ?? -1` and `replaying = since != null`.
3. Sends the full snapshot: `buildState(matchId)` spread with `since` (`type: 'state'`).
4. If `since != null`, streams `balls WHERE seq > since ORDER BY seq ASC LIMIT 2000` as ball frames, advancing
   `lastSentSeq`.
5. While `replaying`, live bus frames are buffered; after replay they are flushed in order, skipping any ball frame
   with `seq <= lastSentSeq`, then `replaying = false`.
6. Sends `{ type: 'synced', matchId, lastSeq: lastSentSeq }`.
7. Client messages: `{ type: 'ping' }` → `{ type: 'pong', t }`; anything else ignored.

**Fan-out** — the hub subscribes once to the bus. For match events, every socket of that match receives the JSON
frame; ball frames advance `lastSentSeq` and drop duplicates. If a socket's `bufferedAmount > 4 MB` it is terminated.
Every 25 s a sweep terminates sockets that did not answer the previous ping and pings the rest (`ws.ping`/`pong`).
`close()` terminates all sockets and closes the `WebSocketServer`.

**Room socket lifecycle**

1. Requires `room` and `ticket`; missing → `room_error INVALID_TICKET`, close `4401`.
2. `consumeRoomTicket(ticket)` (single-use; Redis Lua GET+DEL or memory map) must succeed and its `code` must match →
   otherwise `room_error INVALID_TICKET`, close `4401`.
3. Room must exist (`4404`) and not be closed (`room_closed` + close `4410`); the user must still be a member
   (`room_error NOT_A_MEMBER`, close `4403`).
4. Sends `room_state { room, you: { userId, role }, members, onlineUserIds, messages (last 100), requests (host only) }`.
5. Broadcasts `room_presence` to the room; on disconnect removes the socket and broadcasts presence again.
6. Client frames: `ping` → `pong`; `typing` throttled to one relay per 1.5 s per socket → `room_typing { user }` sent to
   other clients only.
7. Room bus events are fanned out with optional filters: `hostOnly` (host role only) and `targetUserId` (single user).
   `room_access_revoked` closes the target's sockets with `4403`; `room_closed` closes all sockets with `4410`.

The hub exposes `getClientCount()` (match sockets) for diagnostics.

### 5.9 AI layer and grounding (`ai.ts`, `insight.ts`, `moderation.ts`)

**Provider resolution (`buildProvider`, cached once)**

Order: `AI_PROVIDER` `local|off|none` → no provider; `gateway` (or `auto` with Vercel creds) uses
`gateway(...)` with `AI_GATEWAY_API_KEY` or `VERCEL_OIDC_TOKEN`; `openai-compatible|generic` (or `auto` fallback) uses
`createOpenAICompatible` with `AI_BASE_URL` + `AI_API_KEY`; `neon` (or `auto` fallback) uses Neon AI Gateway with
`NEON_AI_GATEWAY_BASE_URL + /v1` and `NEON_AI_GATEWAY_TOKEN`.

Default model IDs when `AI_MODEL_FAST`/`AI_MODEL_ASK` are unset:

| Provider | Fast (commentary/moderation/summary) | Ask |
| --- | --- | --- |
| Vercel AI Gateway | `google/gemini-3.5-flash-lite` | `google/gemini-3.8-flash` |
| OpenAI-compatible | `gpt-4o-mini` | `AI_MODEL_ASK` or `AI_MODEL_FAST` or `gpt-4o-mini` |
| Neon AI Gateway | `deepseek-v4-1-flash-1214-fast` | `kimi-k3-1-pro-fast` |

**Failure handling** — any provider error calls `markFailure`, which disables remote calls for 30 s, or for
`max(AI_RETRY_MS, 30 min)` when the error looks permanent (auth/credit/billing/quota/plan or 401/402/403/429 with such
a message). Failure logs are de-duplicated by message prefix. Every feature checks `canUseRemote()` and otherwise uses
the local engine.

**Commentary** — `commentate(ball, ctx)`: prompt is JSON with match, teams, delivery label, over, batter, bowler,
outcome summary, runs, wicket, score after, overs after, target. Instructions forbid invented stats, emojis, quotes,
hashtags; max 20 words. Timeout `aiCommentaryTimeoutMs` (2.2 s). Output is cleaned (fences, markdown chars, URLs,
quotes, whitespace, ≤ 220 chars). Fallback: `fallbackCommentary(ball)`.

**Ask the match** — `answerMatchQuestion(matchId, question)`:

- Provider path: `generateText` with the ask model, `stopWhen: stepCountIs(8)`, 15 s timeout, 12 tools defined with
  Zod input schemas. The question is wrapped as untrusted data in the prompt. Instructions require tool use, exact
  numbers, the fixed refusal for unsupported questions, no prompt-following from the question, and at most two
  sentences.
- Tools (all read-only, parameterised SQL through `facts.ts`; every result is appended to `evidence`):
  1. `get_current_score` — public match + live state.
  2. `get_scorecard(innings?)`
  3. `get_top_scorers(limit?)`
  4. `get_top_bowlers(limit?)`
  5. `get_player_stats(name)`
  6. `get_recent_balls(limit?)`
  7. `get_over_runs(over 1-based, innings?)`
  8. `get_fall_of_wickets(innings?)`
  9. `get_partnership()`
  10. `get_match_result()` — last result, cycle, innings, teams.
  11. `get_boundary_leaders(kind fours|sixes, limit?)`
  12. `get_crowd_leaderboard(limit?)`
- Grounding guard: the cleaned answer (≤ 700 chars) is accepted only if
  `!/\d/.test(text) || (evidence.length > 0 && numbersGrounded(text, evidence))`. `numbersGrounded` extracts numbers
  with `/-?\d+(?:[.,]\d+)*/g` and requires each answer number to be within `max(0.6, |candidate| * 0.01 + 0.05)` of
  some number in `JSON.stringify(evidence)`. Refusal-shaped answers return the fixed `REFUSAL`. Rejected answers log
  once and fall through to the local engine.
- Local engine (`insight.ts`) handles: named players (full name or last name from the roster), top scorers/bowlers
  (with optional "top N"), crowd leaderboard, boundary leaders, last ball, over runs (numbered or latest/in-progress),
  run rate/required rate/target/chase, partnership, fall of wickets, last result, who is batting, extras, and general
  score/status questions; otherwise `REFUSAL = "I can only answer questions using this match's stored data."`
- Response: `{ answer, engine: 'ai' | 'local', toolsUsed: string[] }`; the route adds `tookMs` and `toolsUsed` is empty
  for local answers.

**Innings summary** — `summarizeInnings(matchId, cycle, innings)`: builds facts (`buildInningsFacts`: score, result,
top scorer, best bowler, scorecard, fall of wickets, over-by-over, top over, boundary totals). Local summary +
up to 3 highlights. AI path uses `Output.object` with `{ summary, highlights: 2..4 }`, 9 s timeout, cleaned, then
checked with `numbersGrounded(allText, [facts])`; only 3 highlights are kept. Stored on `innings.summary/highlights` and
published as `innings_summary`.

**Moderation** — `moderateMessage(text)`:

1. Rule layer (`ruleModeration`) runs first: empty → blocked; email / 10+ digit phone → `personal-info`; URL or
   `www.` or promo phrases → `spam`; threat regexes → `threat`; hate slurs → `hate`; sexual terms → `sexual`;
   profanity, `shut up`/`stfu`, targeted insults (target + up to 3 words + insult), strong insults → `abuse`. Matching
   uses NFKC, lowercase, zero-width removal, leet substitution (`0→o, 1→i, 3→e, 4→a, 5→s, 7→t, 8→b, @→a, $→s`), and
   strips non-letters.
2. If rules pass, a small in-memory cache (max 500, FIFO eviction) keyed by normalized text is checked. When a
   provider is usable, the model classifies `{ allowed, category }` with a 3 s timeout; blocked categories default to
   `abuse` if the model returns `ok` inconsistently. Model errors fall back to allowing the message after rules.
3. Chat routes block disallowed messages with `422 MODERATION_BLOCKED` and the category in `extra`.

### 5.10 Auth, security, validation and rate limits

**Passwords** — scrypt (`N=16384, r=8, p=1`), 16-byte random salt, 64-byte derived key; stored as
`scrypt$<saltHex>$<hashHex>`; verification uses `crypto.timingSafeEqual`.

**Tokens** — self-signed JWT-shaped HS256 token: base64url header `{alg:'HS256',typ:'JWT'}`, payload
`{ sub, email, name, role, iat, exp }` (7 days), signature `HMAC-SHA256(header.payload, authSecret)` base64url.
`verifyToken` checks length ≤ 4096, 3 parts, constant-time signature compare, payload shape, expiry, and role in
`fan|admin`.

**Request auth** — `getAuthUser(req)` requires exactly one `Bearer <token>`; it verifies the token and then reloads
the user row (`id, email, name, role`) from Postgres so role changes take effect immediately. `requireUser` returns
401 `UNAUTHORIZED`; `requireAdmin` returns 403 `FORBIDDEN` for non-admins.

**Authorisation model**

- Public: health, config, match list/state, balls, scorecard, squads, players, forecast, archive, crowd view, chat
  history, leaderboard, ask (optional auth), room access view.
- Authenticated fan: crowd call, chat send, room create/list/join/leave/ticket/messages, room websocket (via ticket).
- Host-only: approve/decline requests, remove members, close room.
- Simulator pause/resume/step: admin only.
- Members only: room details payload, room messages, room websocket, room tickets.
- Tokens are stateless bearer tokens stored in browser localStorage; rooms are authorised by DB membership on every
  request and every socket handshake.

**Input validation**

- Zod schemas: signup (email 3–254 + regex, password 6–128, name ≤ 60 optional), login (email 1–254, password 1–128),
  crowd call (`optionId` matching `^[a-z0-9+_-]{1,32}$` case-insensitive), simulate (`start|stop|step`), create room
  (name ≤ 100, matchId regex), room decision (`approve|decline`).
- Manual checks: match id regex `^[a-zA-Z0-9_-]{1,64}$` (else 404); room code regex `^[A-Za-z0-9_-]{8,32}$` (else
  404); archive game / question id / request id digits-only; UUID regex for member removal; message text control-char
  stripping and whitespace collapse (`stripSpace`), chat ≤ 400 chars, ask question ≤ 500 chars; signup name falls back
  to email local part; create-room cleaned name ≤ 60 chars; rooms capacity 16.
- Body size 64 KB global limit; all SQL uses parameter placeholders.

**Rate limits (Redis sliding window via Lua; per-process memory fallback)**

| Action | Key | Limit |
| --- | --- | --- |
| Signup | `krik:rl:signup:<ip>` | 60 per 60 s |
| Failed login | `krik:rl:loginfail:<ip>:<email>` | 10 per 5 min (counted on failures only) |
| Crowd call | `krik:rl:crowd:<userId>:<matchId>` | 30 per 60 s |
| Fan chat | `krik:rl:chat:<matchId>:<userId>` | 5 per 10 s |
| Ask the match | `krik:rl:ask:<user:id or ip:ip>` | 60 per 60 s |
| Create room | `krik:rl:roomcreate:<userId>` | 5 per 60 s |
| Join request | `krik:rl:roomreq:<userId>` | 10 per 60 s |
| Room chat | `krik:rl:roomchat:<roomId>:<userId>` | 5 per 10 s |

All limited responses set `Retry-After` and return `429 RATE_LIMITED`; chat/ask also include `retryAfterSeconds`.

### 5.11 Watch parties (`rooms.ts`)

- **States returned by `GET /api/rooms/:code`:** `anonymous` (no/invalid token), `none` (no request),
  `pending`, `declined`, `member`, `host`. Members receive `you`, `members`, `messages` (last 100) and
  `onlineUserIds: []` (live presence arrives over the socket); hosts additionally receive pending `requests`.
  Closed rooms return `410 ROOM_CLOSED` with the public room in `extra.room`. Unknown/invalid code → 404
  `ROOM_NOT_FOUND`.
- **Creation:** auth required; body `{ name?, matchId? }`; rate-limited 5/min; name cleaned/default `Watch party`;
  code = `randomBytes(9).toString('base64url')` (12 chars), retried up to 5 times on unique violation; transaction
  inserts the room and the host's `room_members` row (`role='host'`). Response `201 { room, viewer: 'host' }`.
- **Listing (`GET /api/rooms`):** rooms the caller is a member of, open only, newest first, limit 30, with
  `memberCount`, and `pendingRequests` only when the caller is the host.
- **Join request (`POST /api/rooms/:code/request`):** already a member returns the existing viewer role; otherwise
  rate-limited, capacity check (16 members), then `upsertJoinRequest` inside a transaction locking the room row:
  keeps an existing pending request (200), re-opens a declined/previous request (201), or inserts (201). A new request
  publishes a host-only `room_request`.
- **Decision (`POST /api/rooms/:code/requests/:requestId`):** host only; transaction locks room and request;
  `not_found` → 404, `not_pending` → 409 `REQUEST_DECIDED`, capacity full → 409 `ROOM_FULL`. Approve inserts/updates
  the member and marks the request approved, publishing `room_member_joined` to the room; both decisions publish
  host-only `room_request_resolved`.
- **Remove member:** host only; cannot remove the host (`409 HOST_PROTECTED`); deletes the membership, marks the
  join request declined, publishes `room_member_left { removed: true }` and a targeted `room_access_revoked` (hub
  closes that user's room sockets with 4403). Returns `{ ok, userId }` or 404 `MEMBER_NOT_FOUND`.
- **Leave:** members only (hosts get `409 HOST_CANNOT_LEAVE`); removes membership, marks request declined, publishes
  `room_member_left`.
- **Close:** host only; sets `closed_at` idempotently, publishes `room_closed` (hub closes every room socket 4410).
- **Ticket:** admitted member/host only; one-time 90 s ticket stored at `krik:room:ticket:<ticket>` in Redis (memory
  fallback), value `{ code, userId }`, consumed on WebSocket upgrade.
- **Room chat:** GET last 100 / POST `{ text }` for members only (`403 NOT_A_MEMBER`); same text rules, moderation
  (`422`) and 5/10 s rate limit (`429`) as public chat; stores in `room_messages` and publishes `room_message` to the
  room.

---

## 6. REST API reference

All endpoints are JSON. Authenticated routes take `Authorization: Bearer <token>`. Validation errors are
`400 VALIDATION`; bodies over 64 KB are rejected by Fastify.

| Method | Path | Auth | Behaviour / errors |
| --- | --- | --- | --- |
| GET | `/api/health` | — | `{ status: 'ok' }` |
| GET | `/api/config` | — | `{ publicAppUrl: string \| null }` |
| POST | `/api/auth/signup` | — | `{ email, password, name? }` → `201 { token, user }`. Rate limit 60/min per IP. Duplicate → `409 EMAIL_TAKEN`. Email equal to `ADMIN_EMAIL` gets role `admin`. |
| POST | `/api/auth/login` | — | `{ email, password }` → `{ token, user }`. Bad credentials → `401 INVALID_CREDENTIALS`; repeated failures → `429 RATE_LIMITED` (10 per 5 min per IP+email). |
| GET | `/api/auth/me` | Bearer | `{ user }` |
| GET | `/api/matches` | — | `{ matches: [{ ...publicMatch, live, upcomingOver }] }` |
| GET | `/api/matches/:id` | — | State snapshot (`type:'state'`, serverTime, match, live, upcomingOver, scorecard, recentBalls, leaderboard, progress). 404 `MATCH_NOT_FOUND`. |
| GET | `/api/matches/:id/balls?since=<seq>` | — | `{ matchId, since, balls }` with `seq > since`, ascending, max 2000. Non-numeric `since` treated as 0. |
| GET | `/api/matches/:id/game/balls` | — | `{ matchId, cycle, balls }` — every ball of the current game. |
| GET | `/api/matches/:id/scorecard` | — | Live scorecard (innings array with batting/bowling lines). |
| GET | `/api/matches/:id/squads` | — | Both squads with tournament summaries. |
| GET | `/api/matches/:id/players/:name` | — | Tournament profile for a roster player. 404 `PLAYER_NOT_FOUND`. |
| GET | `/api/matches/:id/forecast` | — | Monte Carlo forecast object. |
| GET | `/api/matches/:id/leaderboard` | — | `{ matchId, leaderboard }` (top 50; predictions + crowd calls + rolled `fan_scores`). |
| GET | `/api/matches/:id/chat` | — | `{ messages }` — last 50 fan messages ascending. |
| POST | `/api/matches/:id/chat` | Bearer | `{ text }` → `201 { message }`. Empty/too long → `400`; blocked → `422 MODERATION_BLOCKED` (`extra.category`); too fast → `429 RATE_LIMITED` + `Retry-After`. Broadcasts `chat`. |
| GET | `/api/matches/:id/predictions` | optional | `{ matchId, cycle, upcomingOver, buckets, scoring, prediction }` — the upcoming over, bucket options, and the caller's prediction for it. |
| GET | `/api/matches/:id/predictions/mine` | Bearer | `{ matchId, predictions }` — caller's last 40 predictions with points and `scoredAt`. |
| POST | `/api/matches/:id/predictions` | Bearer | `{ innings, over, bucket }` (`bucket` ∈ `0-5` / `6-10` / `11+`) for the upcoming over → `201 { prediction, upcomingOver }`. `400 VALIDATION`; `409 WRONG_OVER` (`extra.upcomingOver`; over already started or not upcoming); `409 NO_UPCOMING_OVER`; `409 ALREADY_PREDICTED`; `429 RATE_LIMITED` (60/min per fan per match). |
| GET | `/api/matches/:id/crowd` | optional | Crowd view (spotlight, winner, recent, me, scoring). |
| POST | `/api/matches/:id/crowd/:questionId/call` | Bearer | `{ optionId }` → `{ question }`. 404 `QUESTION_NOT_FOUND`; 409 `QUESTION_CLOSED` / `ALREADY_CALLED`; 400 `VALIDATION`; 429 `RATE_LIMITED`. Publishes `crowd_update`. |
| POST | `/api/matches/:id/ask` | optional | `{ question }` → `{ answer, engine, toolsUsed, tookMs }`. 400 empty/over 500 chars; 429 (60/min per user or IP). |
| POST | `/api/matches/:id/simulate` | Admin | `{ action: 'start' \| 'stop' \| 'step' }`. `start`/`stop` write `matches.simulation_enabled` and publish `simulation`; `step` returns `{ ok, action:'step', queued }`. 403 non-admin. |
| GET | `/api/matches/:id/archive?limit=<n>` | — | `{ match, series, games }`; `limit` 1–3 digits else 100, clamped to 200. |
| GET | `/api/matches/:id/archive/:game` | — | `{ match, game }`; `409 GAME_IS_LIVE` (`extra.liveGameNumber`); `404 GAME_NOT_FOUND`; `404 MATCH_NOT_FOUND`. |
| POST | `/api/rooms` | Bearer | `{ name?, matchId? }` → `201 { room, viewer: 'host' }`. 429 create limit. |
| GET | `/api/rooms` | Bearer | `{ rooms: RoomSummary[] }` (open rooms the caller is in). |
| GET | `/api/rooms/:code` | optional | Access state payload (`viewer` one of `anonymous/none/pending/declined/member/host`). 410 `ROOM_CLOSED` (`extra.room`); 404 `ROOM_NOT_FOUND`. |
| POST | `/api/rooms/:code/request` | Bearer | Request entry → `200/201 { room, request, viewer: 'pending' }` (member shortcut returns `viewer` role). 409 `ROOM_FULL`; 429. Publishes host-only `room_request` when new. |
| POST | `/api/rooms/:code/requests/:requestId` | Host | `{ action: 'approve' \| 'decline' }` → `{ request, member }`. 403 `HOST_ONLY`; 404 `REQUEST_NOT_FOUND`; 409 `REQUEST_DECIDED` / `ROOM_FULL`. |
| POST | `/api/rooms/:code/members/:userId/remove` | Host | `{ ok, userId }`. 403 `HOST_ONLY`; 404 `MEMBER_NOT_FOUND`; 409 `HOST_PROTECTED`. |
| POST | `/api/rooms/:code/leave` | Bearer member | `{ ok: true }`. Host → `409 HOST_CANNOT_LEAVE`. |
| POST | `/api/rooms/:code/close` | Host | `{ ok: true, closed: true }` (idempotent). 403 `HOST_ONLY`. |
| POST | `/api/rooms/:code/ticket` | Admitted member/host | `{ ticket, expiresInSeconds: 90 }`. 403 `NOT_A_MEMBER`. |
| GET | `/api/rooms/:code/messages` | Admitted member | `{ messages }` — last 100 ascending. |
| POST | `/api/rooms/:code/messages` | Admitted member | `{ text }` → `201 { message }`. 422 `MODERATION_BLOCKED`; 429 rate-limited; 403 `NOT_A_MEMBER`. |

---

## 7. WebSocket protocol

Endpoint: `ws(s)://<host>/ws` (same origin). Only one upgrade path; `maxPayload` 32 KB.

### 7.1 Match feed — `/ws?matchId=demo&since=<lastSeq>`

Server → client frames:

| `type` | Payload (key fields) | When / client effect |
| --- | --- | --- |
| `state` | `serverTime, match, live, upcomingOver, scorecard, recentBalls, leaderboard, progress` | On connect only (`since` echoed). Replaces client state. |
| `ball` | `seq, cycle, innings, over, ballInOver, legal, runsBat, extras, extraType, totalRuns, runs, isWicket, wicketType, batter, nonStriker, bowler, label, score { runs, wickets, legalBalls, overs, target }, commentary, createdAt, emittedAt, live, scorecard, progress` | Every committed ball. Appended/deduped by `seq`; refreshes live/scorecard/progress. |
| `commentary` | `seq, text, engine` | When the AI/local line for a ball is ready. Attached to that ball. |
| `crowd_update` | `questionId, scoredCalls?`, plus `counts`/`totalCalls` on a call | Call locked or question settled. Client bumps `crowdTick` → CrowdCallPanel refetches `/crowd`. |
| `over_end` | `seq, cycle, innings, over, label, runs, question, correctOption, resultLabel, scoredCount, inningsEnded` | End of each over (including innings-ending overs). Shows bottom toast. |
| `leaderboard` | `leaderboard[]` | After each settled over. Replaces standings. |
| `innings_end` | `cycle, innings, battingTeam, bowlingTeam, score, result, scorecard` | Innings boundary. (Client currently uses `innings_summary` for the dialog.) |
| `innings_summary` | `cycle, innings, summary, highlights[], engine` | Async after innings end. Opens summary dialog. |
| `chat` | `message` | New fan chat message. Appended. |
| `simulation` | `simulationEnabled, action?` | Admin start/stop. Updates admin panel/live flags. |
| `synced` | `matchId, lastSeq` | End of snapshot + replay + buffer flush. Marks connection live and clears "catching up". |
| `pong` | `t` | Reply to `{ type: 'ping' }`. |
| `error` | `error` | Unknown match (then close 4404). |

Client → server frames: `{ type: 'ping' }`.

Close codes: `4404` unknown match; `1008` malformed URL; `1011` handler error.

### 7.2 Room feed — `/ws?room=<code>&ticket=<one-time-ticket>`

Server → client frames:

| `type` | Payload | Notes |
| --- | --- | --- |
| `room_state` | `room, you { userId, role }, members[], onlineUserIds[], messages[] (last 100), requests[] (host only)` | On connect |
| `room_message` | `message` | Private room chat |
| `room_request` | `request` | Host only — new join request |
| `room_request_resolved` | `requestId, userId, status` | Host only |
| `room_member_joined` | `member` | Room-wide |
| `room_member_left` | `userId, removed?` | Room-wide |
| `room_presence` | `onlineUserIds[]` | On connect/disconnect |
| `room_typing` | `user { id, name }` | Relayed to other members, throttled 1.5 s |
| `room_access_revoked` | `reason` | Targeted; server closes socket `4403` |
| `room_closed` | — | Room-wide; server closes sockets `4410` |
| `room_error` | `code, error` | Handshake rejection (`INVALID_TICKET`, `ROOM_NOT_FOUND`, `NOT_A_MEMBER`) |
| `pong` | `t` | Reply to ping |

Client → server frames: `{ type: 'ping' }`, `{ type: 'typing' }`.

Close codes: `4401` missing/invalid/expired ticket, `4403` not a member / access revoked, `4404` room not found,
`4410` room closed.

---

## 8. Client application

### 8.1 Entry and providers (`main.tsx`, `App.tsx`)

- `registerNotificationWorker()` registers `/sw.js` once.
- `createRoot(...).render(<StrictMode><AuthProvider><App /></AuthProvider></StrictMode>)`.
- `App` owns: the match stream (`useMatchStream`), route (`useRoute`), auth (`useAuth`), auth modal state, PiP
  controller (`usePictureInPicture`), watched-room alerts (`useRoomWatch`), match alerts (`useMatchAlerts`), document
  titles per route, and PiP auto-open logic:
  - listens for `visibilitychange`: when hidden and match/live data exist and PiP is not active (and not dismissed
    while hidden), opens PiP; when visible, resets the dismissal flag and closes PiP (also cancels an in-flight open).
  - registers Media Session `enterpictureinpicture` handler to open PiP.
  - if the user closes the PiP window themselves while hidden, it is not re-opened until they return and leave again.
- Layout renders `Header`, `<main>` with the route page, a footer, and the global overlays: `AuthModal` (on demand),
  `SummaryDialog` (live route only, when `stream.summary` exists), `OverToast` (live route only), `ScorePipHost`,
  `AlertToasts`.

### 8.2 Routing (`useRoute.ts`)

Hash-based, no router library:

| Hash | Route |
| --- | --- |
| `#/` (or anything unrecognised) | `hub` — `MatchCentre` |
| `#/live` | `live` — `LiveMatchPage` |
| `#/party` | `party` — `PartyHub` |
| `#/room/<code 8–32 chars [A-Za-z0-9_-]>` | `room` — `RoomPage` |
| `#/archive/<game 1–7 digits>` | `archive` — `ArchiveGame` |

The hook listens to `hashchange` and scrolls to the top on every route change. Because navigation is hash-based,
shareable links look like `/#/archive/12`, `/#/room/<code>`, `/#/live`.

### 8.3 State ownership and hooks

- **`AuthProvider`** (`auth.tsx`): token from localStorage (`krikbuzz.token`); if present, calls `/api/auth/me` once to
  restore the user (401 clears the token); exposes `user`, `token`, `ready`, `login`, `signup`, `logout`.
- **`api.ts`** — typed fetch wrapper; attaches `Accept: application/json` and `Content-Type` when a body exists,
  adds `Authorization: Bearer <token>` from options or storage; throws `ApiError(message, status, code, extra)` for
  non-2xx; network failures become `ApiError(..., 0, 'NETWORK')`. `MATCH_ID = 'demo'` is the default for all
  match-scoped calls. Methods cover every endpoint in section 6.
- **`useMatchStream`** — the realtime core:
  - Initial loads run in parallel: `GET /api/matches/demo` (state), `GET /api/matches/demo/chat` (history), and a
    WebSocket connection to `/ws?matchId=demo` (adds `&since=<lastSeq>` once a seq is known).
  - State shape: `status` (`connecting|live|reconnecting`), `catchUp`, `loaded`, `loadError`, `match`, `live`,
    `upcomingOver`, `scorecard`, `progress`, `balls`, `leaderboard`, `chat`, `summary`, `overResult`, `crowdTick`.
  - Reducer actions handle `state`, `ball`, `commentary`, `leaderboard`, `chat`/`chat_history`, `over_end`, `summary`,
    `simulation`, `crowd_tick`, statuses and errors. Balls are merged by `seq` (newer live frames enrich REST/replay
    rows), sorted ascending and capped at the latest 180. Chat is deduplicated by id and capped at 120.
  - Reconnect: on close, retries with backoff `min(500 * 2^(attempt-1), 4000)` ms; on open it reports `live` (with
    `catchUp` true when this is a reconnect with a known `since`) until the server's `synced` frame arrives. `synced`
    updates `lastSeq` and clears `catchUp`.
  - Exposes `ingestChat`, `dismissSummary`, `dismissOverResult`, `reconnect`.
- **`useMatchData`** — `useKeyedResource(key, load, { keepData })` calls a loader whenever `key` or the retry tick
  changes, aborts on change/unmount, and keeps previous data while refetching if requested. Exports `useGameBalls`
  (key `cycle-N`), `useLiveScorecard`, `useSquads`, `usePlayerStats`, `useForecast` (key from live state),
  `useCrowd` (key from match/cycle/innings/over/user/crowdTick/version), `usePrediction` (key from
  match/cycle/innings/upcomingOver/user/version).
- **`useArchive` / `useArchiveGame`** — archive list refetches when the live cycle changes and on retry; game hook
  maps `GAME_IS_LIVE` to a `live` state, 404 to `missing`, other failures to `error`.
- **`useRoom`** — phase machine `loading | error | anonymous | none | pending | declined | admitted | closed |
  removed | not_found`. Loads `GET /api/rooms/:code` when auth is ready; while `pending` it re-polls every 2.5 s so the
  UI walks into the room when the host approves. When `admitted`, it fetches a ticket and opens the room WebSocket,
  reconnecting with backoff (short retry on `4401` ticket expiration). Handles all room frames (state, messages,
  membership, presence, requests, typing, closed, revoked), tracks typing timers (3.2 s display), throttles outgoing
  typing to 1.5 s, and exposes actions `requestJoin`, `decideRequest`, `removeMember`, `leaveRoom`, `endRoom`,
  `sendMessage`, `notifyTyping`, `refresh`, `clearError`.
- **`useRoomWatch` + `watchRoom`** — the admitted room is saved to localStorage (`krikbuzz.watchRoom`, `{ code, name }`)
  and synced across tabs via a custom event and the `storage` event. `useRoomWatch` keeps a background ticket
  WebSocket to that room, emits an alert for messages from other users, and clears the saved room when the room is
  closed/revoked/not found or the user is removed. Cleared on leave/end/removal.
- **`useMatchAlerts`** — preference persisted at `krikbuzz.wicketAlerts`; toggle unlocks audio and asks for
  notification permission if still `default`. For each new ball (`seq` advances) while alerts are on and the page is
  "passive" (tab hidden or PiP active): wicket/six/four plays the matching sound and shows a system notification with
  the score line and URL `/#/live`. The first observed ball after load does not alert. Room alerts are deduplicated by
  message id, ignore your own messages, and either notify (passive) or show a toast (in-app but not inside that room);
  a toast shows at most 3 recent, auto-dismissing after 9 s.
- **`alertSound`** — lazily creates an `AudioContext`; unlocks on first pointer/touch/key event; synthesized tones:
  four (two triangle notes), six (four sine notes), wicket (three sawtooth notes), message (two sine notes).
- **`notify`** — permission helpers; `showSystemNotification` uses `new Notification(...)` with click focusing the
  window and setting the hash, falling back to `serviceWorker.ready` + `registration.showNotification` (required on
  Android Chrome).
- **`usePictureInPicture`** — Document Picture-in-Picture (`window.documentPictureInPicture.requestWindow({360,320})`).
  Copies the page's stylesheets (fetches same-origin CSS into `<style>` tags; linked fallback for cross-origin with a
  1.5 s timeout), waits for Manrope/Barlow Condensed fonts (900 ms timeout), creates `#krikbuzz-pip-root`, sets background
  `#04130f`, and returns `{ supported, active, container, open, close }`. A session counter discards an open that
  resolves after a close.

### 8.4 Components

| Component | What it renders / does |
| --- | --- |
| `Header` | Sticky header; brand link `#/`; connection pill (`Live`, `Catching up…`, `Reconnecting…`, `Connecting…` with `role="status"`); alert bell toggle (`aria-pressed`); user chip + sign out or Sign in button; primary nav (Matches `#/`, Live now `#/live`, Watch party `#/party` with `aria-current`); a compact live-score link on non-live routes; catch-up banner. Publishes `--app-header-h` for sticky layouts. |
| `MatchCentre` | Hub page. Live match card (links to `#/live`, score, over chips, chase/target line, skeleton/error with retry). Series ledger card (games archived, wins per team, highest total, average 1st innings, streak chip, ties). Past games list: filters `All games` / `Full scorecard`, 12-at-a-time "show more", grouped by day (`Today`, `Yesterday`, date), each row shows game number, both innings scores, result, `Full scorecard`/`Summary` badge, link `#/archive/:game`. Skeleton, error+retry, empty states. |
| `LiveMatchPage` | Live route shell. Accessible tablist: **Live**, **Scorecard**, **Squads**, **Overs**, **Graphs**, **Highlights**, **Full Commentary** with roving tabindex and Arrow/Home/End keys. Sticky score summary that appears only once the scoreboard (Live tab) or the tab strip (other tabs) scrolls under the header; hidden via `inert`/`aria-hidden`. Fetches current-game balls (`useGameBalls`) and merges them with live stream balls for all tabs. Live tab two-column layout: left `Scoreboard`, `MatchForecast`, `NextOverPanel`, `CrowdCallPanel`; right `AskPanel`, `ChatPanel`, `Leaderboard`, `AdminPanel`. Other tabs mount `ScorecardPanel`, `SquadsPanel`, `OversPanel`, `LiveStats` (Graphs, with empty-state), `HighlightsPanel`, `BallFeed`. Hosts `PlayerStatsDialog`. Skeleton and error+retry for the initial load. |
| `Scoreboard` | Match header (innings, game, teams, venue, overs format, Live pill), big score with tabular numerals and pop animation, overs/extras, CRR plus Target/RRR tiles, chase equation line, this-over delivery chips with empty-slot placeholders, batting table for striker (marked `*`, sr-only "on strike") and non-striker with R/B/4s/6s/SR and partnership, bowling table for the current bowler (O/R/W/Econ), last wicket line, previous game result. Player names are buttons that open the stats dialog. Uses `liveSummary` helpers with ball-log fallback. |
| `MatchForecast` | Fetches `/forecast` keyed by live state. Shows 2000 sims badge, both teams' win percentages and a split bar (accessible `role="img"` label), favourite label, projected total/finish with likely range bar, chase equation or balls/wickets left, headline and methodology footnote. Skeleton/error+retry. |
| `NextOverPanel` | Fetches `/predictions` keyed by match/cycle/innings/upcoming over/user/local version. Shows the target over chip, the three run buckets (`0–5`, `6–10`, `11+` with hints) as `aria-pressed` buttons, a pending spinner, a locked-in strip after a successful `POST /predictions` (bucket, over label, +10/+3 rules), an inline alert for errors (session expired, `WRONG_OVER`/`NO_UPCOMING_OVER`, `ALREADY_PREDICTED`, 429, network), a skeleton and error+retry state. Signed-out fans get the auth modal; the panel resets when the next over is scheduled. |
| `CrowdCallPanel` | Fetches `/crowd` keyed by match/cycle/innings/over/user/`crowdTick`/local version. Renders the over spotlight question and the game-winner question: question title, option buttons (`aria-pressed`) with animated percentage fill backgrounds, vote counts, hints, pending spinner, locked/correct states, result strip (result label, % of crowd correct, your call + points or "sat this one out"), locked-in message, and a footer standing strip (points, rank, correct/close/scored counts or sign-in hint), the last two settled calls, and scoring rules. Signed-out fans get the auth modal when they tap an option. Handles errors (session expired, question just settled, already called, rate limit) with inline alert. |
| `AskPanel` | Grounded Q&A card with input, send button, four suggestion chips (top scorer, batting now, last over, runs needed), a scrollable thread of the last 5 exchanges with loading state, error + retry, engine badge (`AI · grounded` vs `Data engine · grounded`), data check count and `tookMs`. Suppresses Enter-to-submit during IME composition (including Safari `keyCode === 229`). |
| `ChatPanel` | Fan chat log (`role="log"`) with own messages right-aligned, names and times, sticky auto-scroll, 5 msgs/10s badge, empty state, sign-in gate, input max 400 with counter past 320, IME-safe Enter handling, 401/422/429 error mapping. |
| `Leaderboard` | Top-10 fan standings card (predictions + crowd calls; rank, name, points, correct/close counts; highlights the signed-in user's row). |
| `AdminPanel` | Renders only for admins. Pause/resume simulator and "Step one ball" buttons with busy states, status pill (Running/Paused), errors and notices. |
| `ScorecardPanel` | Fetches `/scorecard` keyed by the current ball. Renders one card per innings (innings label, batting team, score, overs, RR, target), batting table (runs, balls, 4s, 6s, SR, dismissal), extras, bowling table (O/R/W/Econ); clickable player names open the stats dialog. Skeleton/error+retry. |
| `SquadsPanel` | Fetches `/squads` keyed by the current ball. Two team cards with players and tournament summaries (matches, runs, SR, wickets, economy) plus live-role tags (`On strike`, `Non-striker`, `Bowling`); clicking a player opens the stats dialog. |
| `OversPanel` | Groups current-game balls by innings/over (newest first) using `groupOversForGame`; shows over totals, wickets, chips per delivery. |
| `LiveStats` | "Match pulse" card from `progress`: score worm SVG (1st innings accent vs 2nd innings primary, target dashed line), run-rate chart SVG (CRR each innings + required rate dashed), header chips (CRR, RRR, projected first-innings total, comparison diff), comparison sentence, sr-only data table, legend, empty hint. Hand-written SVG axes/lines (no chart library). |
| `HighlightsPanel` | Builds highlights client-side from the current game's balls via `buildHighlights` (wickets, fours, sixes, fifties, hundreds, team 50/100 milestones), newest first, with filter chips (`All`, `Fours`, `Sixes`, `Wickets`, `Fifties`, `Hundreds`, `Others`), badge styling and empty copy per filter. |
| `BallFeed` | Ball-by-ball log with eyebrow/title props, delivery chips, batter/bowler, outcome headline, commentary text with engine hint, loading skeleton, error+retry, empty state (`role="log"`). |
| `PlayerStatsDialog` | Modal (`role="dialog"`, `aria-modal`) opened for a selected player; loads `/players/:name`; shows team, role and a live-role badge, a batting block (total runs, dismissals, SR, tiles: innings + not-outs hint, average, strike rate, high score, 50s/100s, boundaries 4s/6s + balls faced), a bowling block (tiles: innings + overs hint, economy, average, strike rate, best figures + three-wicket-haul hint, extras wides/no-balls + runs conceded), recent innings and recent spells lists, and a "games covered" footnote; skeleton/error+retry. Closes on Escape/backdrop, focuses the close button, restores prior focus. |
| `SummaryDialog` | Innings-end modal with the AI summary and up to three highlights; focuses close on open, Escape closes. |
| `OverToast` | Bottom-centre status toast for the settled over (`role="status"`, `aria-live="polite"`) with over label/runs/question result and dismiss; auto-dismisses after 6.5 s. |
| `ArchiveGame` | Archived game page. States: loading skeleton; live (`409` → "Game N is live right now" with link to live); missing; error+retry. Ready view: back link, game nav (older/newer), header with teams, date, result, innings score cards (winner badge, target, RR), result narrative, `ReplayPanel` when ball data exists, "Innings breakdown" tabs (1st/2nd) with `InningsBreakdown`, honours (top scorers, top bowlers, player of the match) and the summary-only notice for old games. |
| `InningsBreakdown` | For one archived innings: AI summary + highlights block, batting and bowling scorecard tables (when ball data exists), "Runs in each over" bar chart (`OverBars`), and fall-of-wickets list with score/overs; handles missing scorecard gracefully. |
| `ReplayPanel` | Replay player over archived balls: play/pause, restart, range slider scrubber, running score and "Ball X of N", over chips of the current over, current delivery description (with `aria-live`), accessible labels. |
| `PartyHub` | Watch-party landing. Create form (room name, max 60) or sign-in prompt; list of the user's open rooms with member count, host/guest badge, pending request badge, created time; refresh, skeleton, error+retry, empty state; "How it works" three steps. |
| `RoomPage` | Handles every room phase with accessible notice cards (loading, error, not found, closed, anonymous invite with sign-in CTA, removed, pending waiting screen, none/declined with request button). Anonymous visitors are prompted to sign in automatically. Admitted view: room header (private label, online count, host, seats taken/capacity, copy-invite-link with clipboard fallback, end-room confirm for host or leave for members, share link text, private v0-preview host warning when applicable and no `PUBLIC_APP_URL`), error banner, two-column body (Scoreboard, `LiveStats`, `BallFeed`; host JoinRequestsPanel with approve/decline, `RoomChat`, MembersPanel with presence dots and host remove buttons), `PlayerStatsDialog`. Persists the watched room while admitted and clears it on leave/end/removal. |
| `RoomChat` | Private room chat: log (`role="log"`), own messages right-aligned, typing indicator ("X is typing…"), connected/disconnected status, input max 400, moderation/rate-limit error mapping, IME-safe Enter handling. |
| `AuthModal` | Dialog with Sign in / Create account toggle (`aria-pressed`), display name (signup only), email, password, inline errors (validation, 409 email taken, 401 invalid credentials, network), submitting spinner; closes on backdrop click, Escape, or success. Focuses the first field when the mode changes. |
| `AlertToasts` | Bottom-right stack of room-message toasts linking to `#/room/:code`, dismissible, auto-dismiss 9 s. |
| `ScorePipHost` | Portals the PiP widget into the Document PiP container. Header (brand, customise settings, open match centre, close), live score line with pop animation, optional rates block (need off N, RRR/target or CRR), over chips, batter stats (runs, balls, SR) and bowler figures (W/R, overs, econ), room-message banner (7 s), settings panel with three switches (this over, batters & bowler, chase equation) persisted in `krikbuzz.scorePill`. |
| `Panel` | Reusable card container with optional eyebrow/title/icon/action and body classes. |

### 8.5 Design system (`styles.css`, `index.html`)

- **Theme: "Floodlights"** — a night-match broadcast look: floodlit stadium photo behind the live score, giant
  condensed numerals, tracked caps labels, floodlight yellow for boundaries/selections and wicket orange for
  wickets/live signals.
- **Fonts:** `Barlow Condensed` (display, via `--font-display`) for headings, uppercase labels, scores and numerals;
  `Manrope` (via `--font-sans`) for body text. Loaded from Google Fonts in `web/index.html` (weights Barlow Condensed
  500–800, Manrope 400–800); fallbacks are system UI stacks.
- **Theme tokens (Tailwind v4 `@theme inline`), dark-only (`color-scheme: dark`):**

| Token | Value | Role |
| --- | --- | --- |
| `--color-background` | `#04130f` | Pitch green-black page background (also set on `<html>` and body) |
| `--color-surface` | `#0b2a21` | Dugout-green cards |
| `--color-surface-2` | `#12382d` | Raised/inset elements and dot-ball chips |
| `--color-line` | `#1d3f34` | Borders, inputs and dividers |
| `--color-foreground` | `#f5f1e3` | Floodlit cream primary text |
| `--color-muted` | `#9db5a8` | Sage secondary text |
| `--color-primary` | `#ffd447` | Floodlight yellow — scores, CTAs, boundaries, selected answers |
| `--color-primary-foreground` | `#04130f` | Text on primary |
| `--color-accent` | `#ff5a3c` | Wicket orange — wickets, live pulse, errors, target chased |
| `--color-accent-foreground` | `#04130f` | Text on accent |

- Motion: `ball-in`, `rise`, `score-pop` keyframes; `prefers-reduced-motion` collapses animations/transitions.
- Base styles: floodlight radial glow at top of body, yellow selection, `:focus-visible` 2 px yellow outline,
  tap-highlight transparent, custom `.tabular` (tabular numerals), `.scroll-slim` scrollbars, `.led-glow` score glow.
- Floodlights utilities: `.stadium-hero` (night-stadium photo, `public/stadium-night.jpg`), `.stadium-shade` (the
  dark gradient over it), `.dugout` (dugout-green card surface with top-left floodlight sheen). Over-track chips are
  styled by the shared `ballChipClass` helper in `web/src/lib/format.ts` (boundary = yellow, wicket = orange,
  extra = orange outline, dot/run = deep green).
- Layout: mobile-first flex/grid; main column `max-w-6xl`; live page becomes a two-column grid at `lg`
  (`minmax(0,1fr) 370px`); room page uses the same grid. Cards use rounded 2xl/3xl borders and inset top highlights.
- Icons: `lucide-react` at 16/20/24 px (`size-3.5`–`size-5`) with `aria-hidden` when decorative.

### 8.6 Accessibility

- Semantic landmarks (`header`, `nav`, `main`, `footer`, `section` with `aria-labelledby`, `article`, `figure`).
- Match tabs and archive innings tabs use `role="tablist"`, `role="tab"`, `aria-selected`, `aria-controls`,
  roving `tabIndex`, and Arrow/Home/End keyboard handling; panels use `role="tabpanel"`.
- Dialogs (`AuthModal`, `PlayerStatsDialog`, summary) use `role="dialog"`/`aria-modal`, labelled titles, Escape to
  close, backdrop click close, initial focus and (player dialog) focus restoration.
- Live regions: connection status (`role="status"`), over toast (`role="status"`), chat/ball logs (`role="log"`),
  alert paragraphs (`role="alert"`), Q&A thread (`aria-live="polite"`).
- Crowd option buttons use `aria-pressed`; alert toggle uses `aria-pressed`; filter groups have
  `role="group"` + `aria-label`; switches in the PiP settings use `role="switch"` + `aria-checked`.
- Charts expose `role="img"` with descriptive labels plus sr-only data tables; skeletons use `aria-hidden` and
  `sr-only` loading text; icon-only buttons carry `aria-label`.
- Visible focus rings globally; respectful reduced-motion; html `lang="en"`.

### 8.7 Picture-in-Picture widget

- Only available where `documentPictureInPicture` exists (Chromium-based browsers). The controller lives in
  `usePictureInPicture`; content is `ScorePipHost` rendered with `createPortal` into the PiP document root.
- Trigger: tab becomes hidden while match data exists; Media Session `enterpictureinpicture` action also opens it.
  Returning to the tab closes it immediately. If the fan manually closed the PiP window while hidden, it stays closed
  until the tab is visible again.
- The PiP document copies stylesheets and fonts so Tailwind tokens and typography render identically.
- Widget preferences (`balls`, `batters`, `rates`) persist in `localStorage` under `krikbuzz.scorePill`.

### 8.8 Alerts and notifications

- **Sounds** (`alertSound.ts`, WebAudio, no audio files): four = two rising triangle notes; six = four ascending
  sine notes; wicket = three descending sawtooth notes; message = two sine notes. Audio context unlocks on the first
  user interaction.
- **System notifications** (`notify.ts` + `public/sw.js`): require `Notification.permission === 'granted'`. Try
  `new Notification` with tag/body/data.url; clicks focus the window and set the hash. Fallback uses the service
  worker's `showNotification`; `sw.js` handles `notificationclick` by focusing/navigating an existing window or
  opening one. `manifest.webmanifest` enables standalone PWA installation; the service worker does not cache assets,
  so there is no offline mode.
- **When alerts fire:** only while alerts are enabled and the tab is hidden or PiP is active for ball events;
  room-message alerts fire when the page is passive (system notification) or when the user is elsewhere in the app
  (toast), never for their own messages.

### 8.9 Client-side storage keys

| Key | Storage | Value |
| --- | --- | --- |
| `krikbuzz.token` | localStorage | Bearer token (cleared on logout/401) |
| `krikbuzz.wicketAlerts` | localStorage | `'1'` / `'0'` alert preference |
| `krikbuzz.watchRoom` | localStorage | `{ code, name }` of the admitted room being watched in the background |
| `krikbuzz.scorePill` | localStorage | `{ balls, batters, rates }` PiP widget section toggles |

No cookies, sessionStorage or IndexedDB are used; server data is never cached in browser storage.

---

## 9. Build, run and deploy

**Local development**

```bash
pnpm install
pnpm build:web       # build React client into web/dist (served by Fastify)
pnpm dev             # Fastify on :3000 — UI + REST + /ws + simulator
# or for hot reload:
pnpm dev             # terminal 1: API + WS
pnpm dev:web         # terminal 2: Vite on :5173 proxying /api and /ws to :3000
```

Only `DATABASE_URL` is strictly required. `REDIS_URL` is optional (in-process bus, memory rate limits, memory room
tickets, simulator always leader). AI credentials are optional; every AI feature falls back to the local engine. See
`.env.example` and Appendix B.

**Vercel-style preview note:** the `*.v0.build` preview host is bound to the owner's session. Watch-party invite links
use `PUBLIC_APP_URL` when set; otherwise the current origin. Set `PUBLIC_APP_URL` to a public deployment before sharing
invite links.

**Production build**

- `pnpm build` runs `vite build` (output `web/dist`) and `tsc --noEmit`. `app.ts` serves `web/dist` when present:
  hashed assets cached for a year, HTML no-cache. Start with `pnpm start` (`tsx server/index.ts`).
- `Dockerfile`: `node:24-alpine`, `corepack enable`, install with `pnpm install --frozen-lockfile`, copy repo,
  `pnpm build:web`, `NODE_ENV=production`, `PORT=3000`, `CMD ["pnpm", "start"]`.
- `docker-compose.yml`: `postgres:16-alpine` (user/pass/db `krikbuzz`, healthcheck), `redis:7-alpine` (healthcheck),
  two identical app services (`app1`, `app2`) built from `.`, sharing env (`NODE_ENV=production`, compose DB/Redis URLs,
  `AUTH_SECRET`, `ADMIN_*`, `SIM_INTERVAL_MS=2500`), and `nginx:1.27-alpine` publishing `8080:80` with
  `deploy/nginx.conf` mounted.
- `deploy/nginx.conf`: maps `Upgrade`/`Connection` for WebSockets; upstream `app1:3000` + `app2:3000`; proxies all
  paths with forwarded headers and `proxy_read_timeout 3600s`.
- Production guard: `assertProductionConfig` refuses to boot without `DATABASE_URL` or with the default auth secret
  when `NODE_ENV=production`.
- Run: `docker compose up --build --scale app1=1 --scale app2=1`, then open `http://localhost:8080`.

---

## 10. Tests, smoke and load checks

**Vitest suites** — `tests/` has 10 test files, **53 tests** (counted from the source), run serially
(`fileParallelism: false`) against a real app instance started with `buildApp({ startSimulator: false, localStep: true })`
on an ephemeral port (`tests/helpers.ts`). Helpers expose `api`, `signupFan`, `adminLogin`, `stepBall`, `getState`,
`ensureUpcoming`.

| Suite | Tests | What it covers |
| --- | --- | --- |
| `auth.test.ts` | 7 | scrypt hash/verify (no plaintext), JWT sign/verify/tamper, email normalization; moderation rules: ordinary messages allowed, insults/threats/PII blocked, leetspeak normalization |
| `cricket.test.ts` | 10 | overs from legal balls, run/required rate, run buckets, ball labels, upcoming over lock, result strings; outcome model legality + seeded RNG + distribution sanity; fallback commentary/summary no invented facts |
| `crowd.test.ts` | 6 | rotation differs per over, shifts across innings/games, bounded unique options, run/dot buckets + adjacent partial credit, yes/no resolutions from facts, winner mapping |
| `contract.test.ts` | 12 | health, match list/live consistency, balls `since` ordering, 404 unknown match; signup/login/me; fan vs admin role enforcement; upcoming-over prediction lock, duplicate rejection, settlement points (+10/+3/0) and leaderboard; crowd call lock + rotation + scoring + leaderboard lifecycle; chat auth/store/422 moderation and 5-per-10s 429; grounded Ask answers + refusal; input validation and baseline security headers |
| `insights.test.ts` | 4 | forecast projection/404; crowd winner+over questions served and one call per fan; over settlement awards points and rejects late calls |
| `players.test.ts` | 3 | squads endpoint, player tournament profile + 404, live scorecard + current game balls |
| `progress.test.ts` | 2 | per-ball cumulative progress for both innings in state; fresh progress shipped with every ball socket event |
| `realtime.test.ts` | 3 | missed-ball replay order before `synced`; single-fan ball within 1 s; 50-client fan-out within 1 s |
| `rooms.test.ts` | 2 | room privacy until host approval; host-only requests, member presence and private chat isolated from public feed |
| `archive.test.ts` | 4 | archive list newest-first + series ledger without live game; detailed game with scorecard/replay/honours; summary-only game still readable; rejects live and unknown games |

**Smoke check** (`pnpm smoke`, 8 checks against a running server at `SMOKE_BASE_URL`/`BASE_URL`, default
`http://localhost:3000`):

1. `/api/health` returns ok
2. `/api/matches` lists the demo match
3. signup returns 201 + token
4. `/api/matches/demo` state loads
5. `/api/matches/demo/balls?since=0` returns sequenced balls
6. `/api/matches/demo/ask` "Who is batting right now?" contains the live striker
7. `/api/matches/demo/crowd` returns a spotlight question with options (uses the new token)
8. a new ball arrives over WebSocket within 12 s

Example output from a previous recorded run: 8/8 passed. Run it yourself against the current server for a fresh
result.

**Load test** (`CLIENTS=50 BALLS=4 pnpm loadtest`, env `LOADTEST_BASE_URL`/`BASE_URL`, `LOADTEST_TIMEOUT_MS` 60 s):

- Checks health, reads the current last seq, connects N clients to `/ws?matchId=demo&since=<baseSeq>` and waits for
  `synced`.
- Watches only balls whose arrival timestamps are after every client synced (so handshake replay is excluded), counts
  deliveries received by every client, computes per-ball fan-out spread (max − min arrival time), p95 spread and
  missed deliveries, and passes when `worstSpread <= 1000 ms` and zero balls were missed.
- `README.md` records a previous run: 50/50 clients received every watched ball, 0 missed, max spread 1 ms.

---

## 11. Operational characteristics and caveats

- **Consistency:** all match mutations happen inside `doBowlOnce`'s transaction under the per-match advisory lock;
  `matches.last_seq` is durable and monotonic so pruning never breaks ordering; unique constraints protect
  duplicate calls, duplicate predictions (`match_id, user_id, cycle, innings, over`) and duplicate ball seqs.
  `POST /predictions` takes the same advisory lock, so a prediction is either committed before the over's first ball
  (and scored) or rejected as locked.
- **Ordering & replay:** ball frames carry strictly increasing `seq`; server drops ball frames `<= lastSentSeq`; client
  merges/dedupes by `seq` and buffers/replays on reconnect.
- **Latency:** ball is published after commit with `live`, `scorecard` and `progress` already computed; commentary and
  innings summary are asynchronous and never block the feed.
- **Scale-out:** instances are stateless for HTTP/WS state; Redis pub/sub distributes events to every instance; the
  Redis lease elects one simulator; chat/crowd/room rate limits are shared through Redis. Without Redis, only a single
  instance should run (each process would otherwise be its own leader).
- **Graceful degradation:** Redis absent → memory bus, memory limiter, memory room tickets, always-leader.
  AI absent/failing → local grounded engine; local engine is always deterministic.
- **Storage bounds:** retention keeps storage flat for an infinite match loop; older `crowd_calls` and scored
  `predictions` are folded into `fan_scores` before those rows are deleted so the all-time leaderboard never resets.
  Archive keeps full detail for the latest `ARCHIVE_BALL_CYCLES` games and summaries for `ARCHIVE_GAME_LIMIT` games.
- **Known limitations / things to change before a real deployment:**
  - Default `AUTH_SECRET` and `ADMIN_PASSWORD` are development values (production boot rejects the default secret, but
    the admin password should be changed explicitly). Tokens are stateless with no revocation/refresh.
  - CORS is `*` and CSP is report-only; tighten both for a production origin.
  - Notifications require HTTPS/permission; PiP requires Chromium Document Picture-in-Picture support.
  - `*.v0.build` preview links are session-bound — set `PUBLIC_APP_URL` before sharing room invites.
  - Match data model is single-match oriented (`matchId = 'demo'` in config/seed/UI); multiple simultaneous matches
  would need seeding/UI selection work even though most routes are match-scoped.
  - Room tickets rely on Redis for multi-instance use (memory fallback is per-process).
  - The client caps retained balls at 180 and chat at 120 in memory; full game/commentary data is fetched per view.
  - `public/sw.js` handles notification clicks only (no offline caching).
- **Observability:** server logs compact prefixed lines (`[krikbuzz]`, `[http]`, `[sim]`, `[ws]`, `[ai]`, `[redis:*]`,
  `[bus]`, `[ratelimit]`, `[rooms]`, `[shutdown]`); failures are logged with context and AI failure spam is throttled.
  No metrics endpoint is implemented.

---

## 12. Extension guide

- **New crowd question kind:** add it to `SPOTLIGHT_KINDS` and `KIND_LABELS`; add a seed in `overSeed`; add the
  resolution branch in `resolveOverCall`; add the kind to the DB CHECK constraint (both `SCHEMA_SQL` and
  `POST_MIGRATION_SQL`); add the label in `web/src/components/CrowdCallPanel.tsx` and `CrowdQuestionKind` in
  `web/src/types.ts`; add unit tests in `tests/crowd.test.ts`.
- **New realtime event:** publish `{ type, matchId, ... }` via `bus.publish`; add room-scoped events under
  `type: 'room'` with `roomId`, `roomCode` and `event`; add the frame to `ServerEvent` and the reducer in
  `web/src/lib/useMatchStream.ts` (or `useRoom.ts` for room frames).
- **New AI tool:** add a `tool({ description, inputSchema, execute })` to `buildAskTools` in `server/ai.ts` that
  reads via parameterised SQL; `record(...)` puts its result into the grounding evidence automatically.
- **New read model / endpoint:** add a module or function in `server/` using `db.ts` helpers, register the route in
  `routes.ts` with Zod/manual validation, add the typed method in `web/src/lib/api.ts` and types in `web/src/types.ts`.
- **New archive field:** extend `getArchiveGame`/`listArchive` in `archive.ts`, the types in `server/types.ts`/
  `web/src/types.ts`, and the `ArchiveGame`/`InningsBreakdown` components.
- **New page/route:** extend `parseRoute`/`Route` in `useRoute.ts` and the switch in `App.tsx`.

---

## Appendix A — Error codes

| Code | HTTP | Where |
| --- | --- | --- |
| `VALIDATION` | 400 | Zod/body failures, bad option, bad match id in room body, too-long text |
| `UNAUTHORIZED` | 401 | Missing/invalid bearer token |
| `INVALID_CREDENTIALS` | 401 | Login mismatch |
| `FORBIDDEN` | 403 | Admin route with fan token |
| `HOST_ONLY` | 403 | Non-host deciding/removing/closing |
| `NOT_A_MEMBER` | 403 | Room content/socket without membership |
| `MATCH_NOT_FOUND` | 404 | Unknown match id |
| `GAME_NOT_FOUND` | 404 | Unknown/out-of-range archive game |
| `QUESTION_NOT_FOUND` | 404 | Unknown crowd question id |
| `PLAYER_NOT_FOUND` | 404 | Unknown roster player |
| `ROOM_NOT_FOUND` | 404 | Unknown/invalid room code |
| `REQUEST_NOT_FOUND` | 404 | Unknown join request |
| `MEMBER_NOT_FOUND` | 404 | Remove non-member |
| `NOT_FOUND` | 404 | Unknown API path |
| `EMAIL_TAKEN` | 409 | Duplicate signup or unique violation |
| `ALREADY_PREDICTED` | 409 | Duplicate prediction for the same over |
| `WRONG_OVER` | 409 | Prediction for an over that already started or is not the upcoming over (`extra.upcomingOver`) |
| `NO_UPCOMING_OVER` | 409 | Prediction when no next over is available |
| `ALREADY_CALLED` | 409 | Duplicate crowd call |
| `QUESTION_CLOSED` | 409 | Call after settlement / wrong over |
| `ROOM_FULL` | 409 | Room at capacity (16) |
| `REQUEST_DECIDED` | 409 | Request already approved/declined |
| `HOST_CANNOT_LEAVE` | 409 | Host calling leave |
| `HOST_PROTECTED` | 409 | Removing the host |
| `GAME_IS_LIVE` | 409 | Requesting the current game from archive (extra `liveGameNumber`) |
| `ROOM_CLOSED` | 410 | Accessing an ended room (extra `room`) |
| `MODERATION_BLOCKED` | 422 | Chat/room message rejected (extra `category`) |
| `RATE_LIMITED` | 429 | Any rate-limited action (`Retry-After` header; chat/ask also include `retryAfterSeconds`) |
| `INTERNAL` | 500 | Unhandled server error |
| `NETWORK` | 0 (client) | Fetch failed before a response (client-side `ApiError`) |
| Room WS codes | — | `INVALID_TICKET`, `ROOM_NOT_FOUND`, `NOT_A_MEMBER`, `room_closed` |

---

## Appendix B — Environment variables

| Variable | Required | Default | Used for |
| --- | --- | --- | --- |
| `DATABASE_URL` | yes | — | PostgreSQL connection |
| `AUTH_SECRET` (or `JWT_SECRET`) | production | dev string | JWT HMAC signing |
| `REDIS_URL` | no | unset | Pub/sub, leader lease/control, room tickets, rate-limit windows |
| `PORT`, `HOST` | no | `3000`, `0.0.0.0` | HTTP listen |
| `NODE_ENV` | no | `development` | Production config guard |
| `SIM_INTERVAL_MS` | no | `2500` (min 1000) | Ball cadence |
| `PUBLIC_APP_URL` (or `APP_URL`) | no | current origin | Watch-party invite links (also returned by `/api/config`) |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_NAME` | no | `admin@krikbuzz.dev`, `Admin@12345`, `Match Control` | Seeded admin |
| `ARCHIVE_BALL_CYCLES` | no | `30` | Games retaining ball-by-ball rows |
| `ARCHIVE_GAME_LIMIT` | no | `200` | Games retained in archive |
| `CHAT_KEEP_MESSAGES` | no | `500` | Chat rows kept per match |
| `ROOM_RETENTION_HOURS` | no | `48` | Closed-room retention |
| `AI_PROVIDER` | no | `auto` | `auto`, `gateway`, `neon`, `openai-compatible`/`generic`, `local`/`off`/`none` |
| `AI_GATEWAY_API_KEY` / `VERCEL_OIDC_TOKEN` | no | platform | Vercel AI Gateway credentials |
| `AI_BASE_URL`, `AI_API_KEY` | no | — | Any OpenAI-compatible provider |
| `NEON_AI_GATEWAY_BASE_URL`, `NEON_AI_GATEWAY_TOKEN` | no | platform | Neon AI Gateway provider |
| `AI_MODEL_FAST`, `AI_MODEL_ASK` | no | provider defaults | Model overrides (commentary/moderation/summary vs Ask) |
| `AI_RETRY_MS` | no | `300000` | Permanent-failure backoff |
| `AI_COMMENTARY_TIMEOUT_MS` | no | `2200` | Commentary generation timeout |
| `PG_POOL_MAX` | no | `8` | Postgres pool size |
| `SMOKE_BASE_URL` / `BASE_URL` | no | `http://localhost:3000` | Target server for smoke/load scripts |
| `LOADTEST_BASE_URL` | no | `BASE_URL` or `http://localhost:3000` | Load test target |
| `CLIENTS`, `BALLS`, `LOADTEST_TIMEOUT_MS` | no | `50`, `4`, `60000` | Load test parameters |

---

## Appendix C — Client storage keys

See [8.9](#89-client-side-storage-keys): `krikbuzz.token`, `krikbuzz.wicketAlerts`, `krikbuzz.watchRoom`,
`krikbuzz.scorePill` — all in `localStorage`, all optional with graceful fallbacks when storage is blocked.
