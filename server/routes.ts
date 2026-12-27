import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import { z } from 'zod'
import { answerMatchQuestion, moderateMessage } from './ai.js'
import { getArchiveGame, listArchive } from './archive.js'
import {
  hashPassword,
  normalizeEmail,
  signToken,
  verifyPassword,
  verifyToken,
  type PublicUser,
  type UserRole,
} from './auth.js'
import type { EventBus } from './bus.js'
import { config } from './config.js'
import {
  buildCrowd,
  ensureQuestions,
  getQuestionTally,
  getQuestionViewForUser,
  isQuestionActive,
  parseQuestionOptions,
  resolveStaleQuestions,
  type QuestionRow,
} from './crowd.js'
import { first, tx } from './db.js'
import { buildForecast } from './forecast.js'
import {
  getBallsSince,
  getCycleBalls,
  getLeaderboard,
  getMatchRow,
  getRecentChat,
  listMatchRows,
  publicMatch,
  toIso,
} from './facts.js'
import { getMatchScorecard, getMatchSquads, getPlayerTournamentStats } from './players.js'
import {
  createPrediction,
  getPredictionView,
  getUserPredictions,
  PREDICTION_BUCKETS,
} from './predictions.js'
import { checkAskRateLimit, checkChatRateLimit, checkRateLimit } from './ratelimit.js'
import {
  closeRoom,
  countRoomMembers,
  createRoom,
  decideJoinRequest,
  getHostName,
  getJoinRequest,
  getRoomByCode,
  getRoomMember,
  insertRoomMessage,
  isRoomCode,
  issueRoomTicket,
  listPendingRequests,
  listRoomMembers,
  listRoomMessages,
  listUserRooms,
  publicRequest,
  publicRoom,
  publicRoomMember,
  publicRoomMessage,
  publicRoomSummary,
  removeRoomMember,
  ROOM_CAPACITY,
  upsertJoinRequest,
  type RoomRow,
} from './rooms.js'
import type { Simulator } from './simulator.js'
import { buildLive, buildState, serializeBall } from './state.js'
import type { ChatRow, MatchRow } from './types.js'

export class HttpError extends Error {
  statusCode: number
  code?: string
  extra?: Record<string, unknown>

  constructor(statusCode: number, message: string, code?: string, extra?: Record<string, unknown>) {
    super(message)
    this.statusCode = statusCode
    this.code = code
    this.extra = extra
  }
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function parse<T>(schema: z.ZodType<T>, data: unknown): T {
  const result = schema.safeParse(data)
  if (!result.success) {
    const issue = result.error.issues[0]
    const path = issue?.path?.length ? `${issue.path.join('.')}: ` : ''
    throw new HttpError(400, `${path}${issue?.message ?? 'Invalid request'}`, 'VALIDATION')
  }
  return result.data
}

function stripSpace(value: string): string {
  return value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function matchIdParam(req: FastifyRequest): string {
  const id = (req.params as { id?: string }).id ?? ''
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(id)) throw new HttpError(404, 'Match not found', 'MATCH_NOT_FOUND')
  return id
}

async function loadMatch(id: string): Promise<MatchRow> {
  const match = await getMatchRow(id)
  if (!match) throw new HttpError(404, 'Match not found', 'MATCH_NOT_FOUND')
  return match
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function roomCodeParam(req: FastifyRequest): string {
  const code = (req.params as { code?: string }).code ?? ''
  if (!isRoomCode(code)) throw new HttpError(404, 'Room not found', 'ROOM_NOT_FOUND')
  return code
}

async function loadRoom(code: string): Promise<RoomRow> {
  const room = await getRoomByCode(code)
  if (!room) throw new HttpError(404, 'Room not found', 'ROOM_NOT_FOUND')
  return room
}

async function ensureRoomOpen(room: RoomRow): Promise<void> {
  if (!room.closed_at) return
  const [hostName, memberCount] = await Promise.all([getHostName(room), countRoomMembers(room.id)])
  throw new HttpError(410, 'This watch party has ended', 'ROOM_CLOSED', {
    room: publicRoom(room, hostName, memberCount),
  })
}

async function requireRoomMember(room: RoomRow, userId: string) {
  const member = await getRoomMember(room.id, userId)
  if (!member) throw new HttpError(403, 'Only admitted members can enter this watch party', 'NOT_A_MEMBER')
  return member
}

async function roomAccessPayload(room: RoomRow, user: PublicUser | null) {
  const [hostName, memberCount] = await Promise.all([getHostName(room), countRoomMembers(room.id)])
  const info = publicRoom(room, hostName, memberCount)
  if (!user) return { room: info, viewer: 'anonymous' as const }
  const member = await getRoomMember(room.id, user.id)
  if (member) {
    const [members, messages, requests] = await Promise.all([
      listRoomMembers(room.id),
      listRoomMessages(room.id, 100),
      member.role === 'host' ? listPendingRequests(room.id) : Promise.resolve([]),
    ])
    return {
      room: info,
      viewer: member.role === 'host' ? ('host' as const) : ('member' as const),
      you: { userId: user.id, role: member.role },
      members: members.map(publicRoomMember),
      messages: messages.map(publicRoomMessage),
      requests: requests.map(publicRequest),
      onlineUserIds: [] as string[],
    }
  }
  const request = await getJoinRequest(room.id, user.id)
  if (request?.status === 'pending') {
    return { room: info, viewer: 'pending' as const, request: publicRequest(request) }
  }
  if (request?.status === 'declined') {
    return { room: info, viewer: 'declined' as const, request: publicRequest(request) }
  }
  return { room: info, viewer: 'none' as const }
}

async function getAuthUser(req: FastifyRequest): Promise<PublicUser | 'invalid' | null> {
  const header = req.headers.authorization
  if (!header) return null
  const [scheme, token, ...rest] = header.trim().split(/\s+/)
  if (scheme?.toLowerCase() !== 'bearer' || !token || rest.length > 0) return 'invalid'
  const payload = verifyToken(token)
  if (!payload) return 'invalid'
  const row = await first<PublicUser>('SELECT id, email, name, role FROM users WHERE id = $1', [payload.sub])
  return row ?? 'invalid'
}

async function requireUser(req: FastifyRequest, reply: FastifyReply): Promise<PublicUser | null> {
  const user = await getAuthUser(req)
  if (!user || user === 'invalid') {
    reply.code(401).send({ error: 'Authentication required', code: 'UNAUTHORIZED' })
    return null
  }
  return user
}

async function requireAdmin(req: FastifyRequest, reply: FastifyReply): Promise<PublicUser | null> {
  const user = await requireUser(req, reply)
  if (!user) return null
  if (user.role !== 'admin') {
    reply.code(403).send({ error: 'Admin role required', code: 'FORBIDDEN' })
    return null
  }
  return user
}

const SignupSchema = z.object({
  email: z.string().trim().min(3, 'Email is required').max(254).regex(EMAIL_RE, 'Enter a valid email address'),
  password: z.string().min(6, 'Password must be at least 6 characters').max(128, 'Password is too long'),
  name: z.string().trim().max(60, 'Name is too long').optional(),
})

const LoginSchema = z.object({
  email: z.string().trim().min(1, 'Email is required').max(254),
  password: z.string().min(1, 'Password is required').max(128),
})

const CrowdCallSchema = z.object({
  optionId: z.string().trim().regex(/^[a-z0-9+_-]{1,32}$/i, 'Invalid call option'),
})

const PredictionSchema = z.object({
  innings: z.number().int().min(1).max(2),
  over: z.number().int().min(0).max(100),
  bucket: z.enum(PREDICTION_BUCKETS),
})

const SimulateSchema = z.object({ action: z.enum(['start', 'stop', 'step']) })

const CreateRoomSchema = z.object({
  name: z.string().max(100, 'Room name is too long').optional(),
  matchId: z
    .string()
    .trim()
    .regex(/^[a-zA-Z0-9_-]{1,64}$/, 'Invalid match id')
    .optional(),
})

const RoomDecisionSchema = z.object({ action: z.enum(['approve', 'decline']) })

function chatMessagePayload(row: ChatRow) {
  return {
    id: row.id,
    matchId: row.match_id,
    userId: row.user_id,
    userName: row.user_name,
    text: row.text,
    createdAt: toIso(row.created_at),
  }
}

export function registerRoutes(app: FastifyInstance, deps: { bus: EventBus; simulator: Simulator }): void {
  app.get('/api/health', async () => ({ status: 'ok' }))

  app.get('/api/config', async () => ({ publicAppUrl: config.publicAppUrl || null }))

  // ---------- Auth ----------
  app.post('/api/auth/signup', async (req, reply) => {
    const body = parse(SignupSchema, req.body)
    const email = normalizeEmail(body.email)
    const name = (body.name && body.name.trim()) || email.split('@')[0]

    const limit = await checkRateLimit(`krik:rl:signup:${req.ip}`, 60, 60_000)
    if (!limit.allowed) {
      reply.header('Retry-After', String(limit.retryAfterSeconds))
      throw new HttpError(429, 'Too many signup attempts. Please try again shortly.', 'RATE_LIMITED')
    }

    const existing = await first<{ id: string }>('SELECT id FROM users WHERE email = $1', [email])
    if (existing) throw new HttpError(409, 'An account with this email already exists', 'EMAIL_TAKEN')

    const role: UserRole = email === config.adminEmail ? 'admin' : 'fan'
    let user: PublicUser
    try {
      const row = await first<PublicUser>(
        `INSERT INTO users (email, name, password_hash, role)
         VALUES ($1, $2, $3, $4)
         RETURNING id, email, name, role`,
        [email, name, hashPassword(body.password), role],
      )
      if (!row) throw new Error('Failed to create user')
      user = row
    } catch (err) {
      if ((err as { code?: string }).code === '23505') {
        throw new HttpError(409, 'An account with this email already exists', 'EMAIL_TAKEN')
      }
      throw err
    }

    reply.code(201).send({ token: signToken(user), user })
  })

  app.post('/api/auth/login', async (req, reply) => {
    const body = parse(LoginSchema, req.body)
    const email = normalizeEmail(body.email)
    const row = await first<PublicUser & { password_hash: string }>(
      'SELECT id, email, name, role, password_hash FROM users WHERE email = $1',
      [email],
    )
    const valid = row ? verifyPassword(body.password, row.password_hash) : false
    if (!row || !valid) {
      const failure = await checkRateLimit(`krik:rl:loginfail:${req.ip}:${email}`, 10, 5 * 60_000)
      if (!failure.allowed) {
        reply.header('Retry-After', String(failure.retryAfterSeconds))
        throw new HttpError(429, 'Too many failed login attempts. Try again later.', 'RATE_LIMITED')
      }
      throw new HttpError(401, 'Invalid email or password', 'INVALID_CREDENTIALS')
    }
    const user: PublicUser = { id: row.id, email: row.email, name: row.name, role: row.role }
    reply.send({ token: signToken(user), user })
  })

  app.get('/api/auth/me', async (req, reply) => {
    const user = await requireUser(req, reply)
    if (!user) return reply
    return { user }
  })

  // ---------- Matches ----------
  app.get('/api/matches', async () => {
    const rows = await listMatchRows()
    const matches = rows.map((row) => {
      const live = buildLive(row)
      return { ...publicMatch(row), live, upcomingOver: live.upcomingOver }
    })
    return { matches }
  })

  app.get('/api/matches/:id', async (req) => {
    const id = matchIdParam(req)
    const state = await buildState(id)
    if (!state) throw new HttpError(404, 'Match not found', 'MATCH_NOT_FOUND')
    return state
  })

  app.get('/api/matches/:id/forecast', async (req) => {
    const id = matchIdParam(req)
    const match = await loadMatch(id)
    return buildForecast(match)
  })

  app.get('/api/matches/:id/archive', async (req) => {
    const id = matchIdParam(req)
    const rawLimit = (req.query as { limit?: string }).limit
    const limit = typeof rawLimit === 'string' && /^\d{1,3}$/.test(rawLimit) ? Number(rawLimit) : 100
    const archive = await listArchive(id, limit)
    if (!archive) throw new HttpError(404, 'Match not found', 'MATCH_NOT_FOUND')
    return archive
  })

  app.get('/api/matches/:id/archive/:game', async (req) => {
    const id = matchIdParam(req)
    const rawGame = (req.params as { game?: string }).game ?? ''
    if (!/^\d{1,7}$/.test(rawGame)) throw new HttpError(404, 'Game not found', 'GAME_NOT_FOUND')
    const found = await getArchiveGame(id, Number(rawGame))
    if (found.kind === 'match_not_found') throw new HttpError(404, 'Match not found', 'MATCH_NOT_FOUND')
    if (found.kind === 'not_found') throw new HttpError(404, 'Game not found', 'GAME_NOT_FOUND')
    if (found.kind === 'live') {
      throw new HttpError(409, 'That game is live right now', 'GAME_IS_LIVE', {
        liveGameNumber: found.liveGameNumber,
      })
    }
    return { match: found.match, game: found.game }
  })

  app.get('/api/matches/:id/balls', async (req) => {
    const id = matchIdParam(req)
    await loadMatch(id)
    const raw = (req.query as { since?: string }).since
    const since = typeof raw === 'string' && /^\d{1,12}$/.test(raw) ? Number(raw) : 0
    const rows = await getBallsSince(id, since, 2000)
    return { matchId: id, since, balls: rows.map(serializeBall) }
  })

  app.get('/api/matches/:id/game/balls', async (req) => {
    const id = matchIdParam(req)
    const match = await loadMatch(id)
    const rows = await getCycleBalls(id, match.cycle)
    return { matchId: id, cycle: match.cycle, balls: rows.map(serializeBall) }
  })

  app.get('/api/matches/:id/scorecard', async (req) => {
    const id = matchIdParam(req)
    const match = await loadMatch(id)
    return getMatchScorecard(match)
  })

  app.get('/api/matches/:id/squads', async (req) => {
    const id = matchIdParam(req)
    const match = await loadMatch(id)
    return getMatchSquads(match)
  })

  app.get('/api/matches/:id/players/:name', async (req) => {
    const id = matchIdParam(req)
    const match = await loadMatch(id)
    const name = ((req.params as { name?: string }).name ?? '').trim()
    if (!name || name.length > 60) throw new HttpError(404, 'Player not found', 'PLAYER_NOT_FOUND')
    const stats = await getPlayerTournamentStats(match, name)
    if (!stats) throw new HttpError(404, 'Player not found', 'PLAYER_NOT_FOUND')
    return stats
  })

  app.get('/api/matches/:id/leaderboard', async (req) => {
    const id = matchIdParam(req)
    await loadMatch(id)
    const leaderboard = await getLeaderboard(id)
    return { matchId: id, leaderboard }
  })

  app.get('/api/matches/:id/chat', async (req) => {
    const id = matchIdParam(req)
    await loadMatch(id)
    return { messages: await getRecentChat(id, 50) }
  })

  // ---------- Call it with the crowd ----------
  app.get('/api/matches/:id/crowd', async (req) => {
    const id = matchIdParam(req)
    const match = await loadMatch(id)
    const auth = await getAuthUser(req)
    const user = auth && auth !== 'invalid' ? auth : null
    return buildCrowd(match, user?.id ?? null)
  })

  app.post('/api/matches/:id/crowd/:questionId/call', async (req, reply) => {
    const id = matchIdParam(req)
    const user = await requireUser(req, reply)
    if (!user) return reply
    const rawQuestionId = (req.params as { questionId?: string }).questionId ?? ''
    if (!/^\d{1,12}$/.test(rawQuestionId)) {
      throw new HttpError(404, 'Question not found', 'QUESTION_NOT_FOUND')
    }
    const questionId = Number(rawQuestionId)
    const body = parse(CrowdCallSchema, req.body ?? {})

    const limit = await checkRateLimit(`krik:rl:crowd:${user.id}:${id}`, 30, 60_000)
    if (!limit.allowed) {
      reply.header('Retry-After', String(limit.retryAfterSeconds))
      throw new HttpError(429, 'You are calling too quickly. Try again shortly.', 'RATE_LIMITED')
    }

    const match = await loadMatch(id)
    await ensureQuestions(match)
    await resolveStaleQuestions(match)

    const question = await first<QuestionRow>(
      'SELECT * FROM crowd_questions WHERE id = $1 AND match_id = $2',
      [questionId, id],
    )
    if (!question) throw new HttpError(404, 'Question not found', 'QUESTION_NOT_FOUND')
    if (question.status !== 'open' || !isQuestionActive(question, match)) {
      throw new HttpError(409, 'That call has closed.', 'QUESTION_CLOSED')
    }
    if (!parseQuestionOptions(question).some((option) => option.id === body.optionId)) {
      throw new HttpError(400, 'Unknown call option', 'VALIDATION')
    }

    // The insert re-checks status in the same statement, so a call that races
    // the over's final ball can never land on an already-settled question.
    const inserted = await first<{ question_id: number }>(
      `INSERT INTO crowd_calls (question_id, match_id, user_id, option_id)
       SELECT q.id, q.match_id, $2, $3
       FROM crowd_questions q
       WHERE q.id = $1 AND q.match_id = $4 AND q.status = 'open'
       ON CONFLICT (question_id, user_id) DO NOTHING
       RETURNING question_id`,
      [questionId, user.id, body.optionId, id],
    )
    if (!inserted) {
      const current = await first<{ status: string }>('SELECT status FROM crowd_questions WHERE id = $1', [
        questionId,
      ])
      if (!current) throw new HttpError(404, 'Question not found', 'QUESTION_NOT_FOUND')
      if (current.status !== 'open') throw new HttpError(409, 'That call has closed.', 'QUESTION_CLOSED')
      throw new HttpError(409, 'You already made this call.', 'ALREADY_CALLED')
    }

    const tally = await getQuestionTally(questionId)
    await deps.bus.publish({ type: 'crowd_update', matchId: id, ...tally })
    return { question: await getQuestionViewForUser(match, question, user.id) }
  })

  // ---------- Predictions ----------
  app.get('/api/matches/:id/predictions', async (req) => {
    const id = matchIdParam(req)
    const match = await loadMatch(id)
    const auth = await getAuthUser(req)
    const user = auth && auth !== 'invalid' ? auth : null
    return getPredictionView(match, user?.id ?? null)
  })

  app.get('/api/matches/:id/predictions/mine', async (req, reply) => {
    const id = matchIdParam(req)
    const user = await requireUser(req, reply)
    if (!user) return reply
    await loadMatch(id)
    return { matchId: id, predictions: await getUserPredictions(id, user.id) }
  })

  app.post('/api/matches/:id/predictions', async (req, reply) => {
    const id = matchIdParam(req)
    const user = await requireUser(req, reply)
    if (!user) return reply
    const body = parse(PredictionSchema, req.body ?? {})

    const limit = await checkRateLimit(`krik:rl:predict:${user.id}:${id}`, 60, 60_000)
    if (!limit.allowed) {
      reply.header('Retry-After', String(limit.retryAfterSeconds))
      throw new HttpError(429, 'You are predicting too quickly. Try again shortly.', 'RATE_LIMITED')
    }

    const result = await createPrediction(id, user.id, body)
    if (!result.ok) {
      if (result.reason === 'match_not_found') throw new HttpError(404, 'Match not found', 'MATCH_NOT_FOUND')
      if (result.reason === 'no_upcoming_over') {
        throw new HttpError(409, 'There is no upcoming over open for predictions right now', 'NO_UPCOMING_OVER')
      }
      if (result.reason === 'already_predicted') {
        throw new HttpError(409, 'You already predicted this over.', 'ALREADY_PREDICTED')
      }
      throw new HttpError(
        409,
        result.upcomingOver
          ? `Predictions are only open for the upcoming over (${result.upcomingOver.label}).`
          : 'Predictions are only open for the upcoming over.',
        'WRONG_OVER',
        { upcomingOver: result.upcomingOver },
      )
    }

    reply.code(201).send({ prediction: result.prediction, upcomingOver: result.upcomingOver })
  })

  // ---------- Chat ----------
  app.post('/api/matches/:id/chat', async (req, reply) => {
    const id = matchIdParam(req)
    const user = await requireUser(req, reply)
    if (!user) return reply
    await loadMatch(id)

    const rawText = (req.body as { text?: unknown } | null)?.text
    const text = typeof rawText === 'string' ? stripSpace(rawText) : ''
    if (!text) throw new HttpError(400, 'Message text is required', 'VALIDATION')
    if (text.length > config.chatMaxLength) {
      throw new HttpError(400, `Message must be ${config.chatMaxLength} characters or fewer`, 'VALIDATION')
    }

    const verdict = await moderateMessage(text)
    if (!verdict.allowed) {
      throw new HttpError(422, 'Message blocked by moderation', 'MODERATION_BLOCKED', { category: verdict.category })
    }

    const limit = await checkChatRateLimit(user.id, id, config.chatMaxMessages, config.chatWindowMs)
    if (!limit.allowed) {
      reply.header('Retry-After', String(limit.retryAfterSeconds))
      throw new HttpError(
        429,
        `You are sending messages too fast. Try again in ${limit.retryAfterSeconds} second${limit.retryAfterSeconds === 1 ? '' : 's'}.`,
        'RATE_LIMITED',
        { retryAfterSeconds: limit.retryAfterSeconds },
      )
    }

    const row = await first<ChatRow>(
      `INSERT INTO chat_messages (match_id, user_id, user_name, text)
       VALUES ($1, $2, $3, $4)
       RETURNING *`,
      [id, user.id, user.name, text],
    )
    if (!row) throw new Error('Failed to store chat message')
    const message = chatMessagePayload(row)
    await deps.bus.publish({ type: 'chat', matchId: id, message })
    reply.code(201).send({ message })
  })

  // ---------- Ask the Match ----------
  app.post('/api/matches/:id/ask', async (req, reply) => {
    const id = matchIdParam(req)
    await loadMatch(id)

    const rawQuestion = (req.body as { question?: unknown } | null)?.question
    const question = typeof rawQuestion === 'string' ? stripSpace(rawQuestion) : ''
    if (!question) throw new HttpError(400, 'Question is required', 'VALIDATION')
    if (question.length > 500) throw new HttpError(400, 'Question must be 500 characters or fewer', 'VALIDATION')

    const auth = await getAuthUser(req)
    const identity = auth && auth !== 'invalid' ? `user:${auth.id}` : `ip:${req.ip}`
    const limit = await checkAskRateLimit(identity, config.askLimitPerMinute)
    if (!limit.allowed) {
      reply.header('Retry-After', String(limit.retryAfterSeconds))
      throw new HttpError(429, 'Too many questions. Please try again shortly.', 'RATE_LIMITED', {
        retryAfterSeconds: limit.retryAfterSeconds,
      })
    }

    const startedAt = Date.now()
    const result = await answerMatchQuestion(id, question)
    return {
      answer: result.answer,
      engine: result.engine,
      toolsUsed: result.toolsUsed,
      tookMs: Date.now() - startedAt,
    }
  })

  // ---------- Simulation control ----------
  app.post('/api/matches/:id/simulate', async (req, reply) => {
    const id = matchIdParam(req)
    const admin = await requireAdmin(req, reply)
    if (!admin) return reply
    await loadMatch(id)
    const body = parse(SimulateSchema, req.body)

    if (body.action === 'step') {
      const result = await deps.simulator.step()
      return { ok: true, action: 'step', queued: result.queued }
    }

    const enabled = body.action === 'start'
    await first('UPDATE matches SET simulation_enabled = $2, updated_at = now() WHERE id = $1 RETURNING id', [
      id,
      enabled,
    ])
    await deps.bus.publish({ type: 'simulation', matchId: id, simulationEnabled: enabled, action: body.action })
    return { ok: true, action: body.action, simulationEnabled: enabled }
  })

  // ---------- Watch party rooms ----------
  app.post('/api/rooms', async (req, reply) => {
    const user = await requireUser(req, reply)
    if (!user) return reply
    const body = parse(CreateRoomSchema, req.body ?? {})
    const matchId = body.matchId ?? config.matchId
    await loadMatch(matchId)

    const limit = await checkRateLimit(`krik:rl:roomcreate:${user.id}`, 5, 60_000)
    if (!limit.allowed) {
      reply.header('Retry-After', String(limit.retryAfterSeconds))
      throw new HttpError(429, 'Too many rooms created. Try again shortly.', 'RATE_LIMITED', {
        retryAfterSeconds: limit.retryAfterSeconds,
      })
    }

    const cleanName = stripSpace(body.name ?? '') || 'Watch party'
    if (cleanName.length > 60) throw new HttpError(400, 'Room name must be 60 characters or fewer', 'VALIDATION')

    const room = await createRoom(user, cleanName, matchId)
    reply.code(201).send({
      room: publicRoom(room, user.name, 1),
      viewer: 'host',
    })
  })

  app.get('/api/rooms', async (req, reply) => {
    const user = await requireUser(req, reply)
    if (!user) return reply
    const rooms = await listUserRooms(user.id)
    return { rooms: rooms.map(publicRoomSummary) }
  })

  app.get('/api/rooms/:code', async (req) => {
    const code = roomCodeParam(req)
    const room = await loadRoom(code)
    await ensureRoomOpen(room)
    const auth = await getAuthUser(req)
    const user = auth && auth !== 'invalid' ? auth : null
    return roomAccessPayload(room, user)
  })

  app.post('/api/rooms/:code/request', async (req, reply) => {
    const code = roomCodeParam(req)
    const user = await requireUser(req, reply)
    if (!user) return reply
    const room = await loadRoom(code)
    await ensureRoomOpen(room)

    const existingMember = await getRoomMember(room.id, user.id)
    if (existingMember) {
      return { room: publicRoom(room, await getHostName(room), await countRoomMembers(room.id)), viewer: existingMember.role }
    }

    const limit = await checkRateLimit(`krik:rl:roomreq:${user.id}`, 10, 60_000)
    if (!limit.allowed) {
      reply.header('Retry-After', String(limit.retryAfterSeconds))
      throw new HttpError(429, 'Too many join requests. Try again shortly.', 'RATE_LIMITED', {
        retryAfterSeconds: limit.retryAfterSeconds,
      })
    }

    const memberCount = await countRoomMembers(room.id)
    if (memberCount >= ROOM_CAPACITY) {
      throw new HttpError(409, 'This watch party is full', 'ROOM_FULL')
    }

    const { request, created } = await upsertJoinRequest(room.id, user)
    if (created) {
      await deps.bus.publish({
        type: 'room',
        roomId: room.id,
        roomCode: room.code,
        hostOnly: true,
        event: { type: 'room_request', request: publicRequest(request) },
      })
    }
    reply.code(created ? 201 : 200).send({
      room: publicRoom(room, await getHostName(room), memberCount),
      request: publicRequest(request),
      viewer: 'pending',
    })
  })

  app.post('/api/rooms/:code/requests/:requestId', async (req, reply) => {
    const code = roomCodeParam(req)
    const user = await requireUser(req, reply)
    if (!user) return reply
    const room = await loadRoom(code)
    await ensureRoomOpen(room)

    const member = await getRoomMember(room.id, user.id)
    if (!member || member.role !== 'host') {
      throw new HttpError(403, 'Only the host can decide who joins', 'HOST_ONLY')
    }
    const rawRequestId = (req.params as { requestId?: string }).requestId ?? ''
    if (!/^\d{1,12}$/.test(rawRequestId)) throw new HttpError(404, 'Request not found', 'REQUEST_NOT_FOUND')
    const body = parse(RoomDecisionSchema, req.body)

    const result = await decideJoinRequest(room.id, Number(rawRequestId), body.action)
    if (result.kind === 'not_found') throw new HttpError(404, 'Request not found', 'REQUEST_NOT_FOUND')
    if (result.kind === 'not_pending') throw new HttpError(409, 'That request has already been handled', 'REQUEST_DECIDED')
    if (result.kind === 'full') throw new HttpError(409, 'This watch party is full', 'ROOM_FULL')

    if (body.action === 'approve' && result.member) {
      await deps.bus.publish({
        type: 'room',
        roomId: room.id,
        roomCode: room.code,
        event: { type: 'room_member_joined', member: publicRoomMember(result.member) },
      })
    }
    await deps.bus.publish({
      type: 'room',
      roomId: room.id,
      roomCode: room.code,
      hostOnly: true,
      event: {
        type: 'room_request_resolved',
        requestId: result.request.id,
        userId: result.request.user_id,
        status: result.request.status,
      },
    })
    return {
      request: publicRequest(result.request),
      member: result.member ? publicRoomMember(result.member) : null,
    }
  })

  app.post('/api/rooms/:code/members/:userId/remove', async (req, reply) => {
    const code = roomCodeParam(req)
    const user = await requireUser(req, reply)
    if (!user) return reply
    const room = await loadRoom(code)
    await ensureRoomOpen(room)

    const actor = await getRoomMember(room.id, user.id)
    if (!actor || actor.role !== 'host') {
      throw new HttpError(403, 'Only the host can remove members', 'HOST_ONLY')
    }
    const targetId = (req.params as { userId?: string }).userId ?? ''
    if (!UUID_RE.test(targetId)) throw new HttpError(404, 'Member not found', 'MEMBER_NOT_FOUND')
    if (targetId === room.host_id) throw new HttpError(409, 'The host cannot be removed', 'HOST_PROTECTED')

    const removed = await removeRoomMember(room.id, targetId)
    if (!removed) throw new HttpError(404, 'Member not found', 'MEMBER_NOT_FOUND')

    await deps.bus.publish({
      type: 'room',
      roomId: room.id,
      roomCode: room.code,
      event: { type: 'room_member_left', userId: targetId, removed: true },
    })
    await deps.bus.publish({
      type: 'room',
      roomId: room.id,
      roomCode: room.code,
      targetUserId: targetId,
      event: { type: 'room_access_revoked', reason: 'removed' },
    })
    return { ok: true, userId: targetId }
  })

  app.post('/api/rooms/:code/leave', async (req, reply) => {
    const code = roomCodeParam(req)
    const user = await requireUser(req, reply)
    if (!user) return reply
    const room = await loadRoom(code)
    await ensureRoomOpen(room)

    const member = await getRoomMember(room.id, user.id)
    if (!member) return { ok: true }
    if (member.role === 'host') {
      throw new HttpError(409, 'Hosts end the room instead of leaving it', 'HOST_CANNOT_LEAVE')
    }
    await removeRoomMember(room.id, user.id)
    await deps.bus.publish({
      type: 'room',
      roomId: room.id,
      roomCode: room.code,
      event: { type: 'room_member_left', userId: user.id, removed: false },
    })
    return { ok: true }
  })

  app.post('/api/rooms/:code/close', async (req, reply) => {
    const code = roomCodeParam(req)
    const user = await requireUser(req, reply)
    if (!user) return reply
    const room = await loadRoom(code)

    const actor = await getRoomMember(room.id, user.id)
    if (!actor || actor.role !== 'host') {
      throw new HttpError(403, 'Only the host can end this room', 'HOST_ONLY')
    }
    if (room.closed_at) return { ok: true, closed: true }
    await closeRoom(room.id)
    await deps.bus.publish({
      type: 'room',
      roomId: room.id,
      roomCode: room.code,
      event: { type: 'room_closed' },
    })
    return { ok: true, closed: true }
  })

  app.post('/api/rooms/:code/ticket', async (req, reply) => {
    const code = roomCodeParam(req)
    const user = await requireUser(req, reply)
    if (!user) return reply
    const room = await loadRoom(code)
    await ensureRoomOpen(room)
    await requireRoomMember(room, user.id)
    return issueRoomTicket({ code: room.code, userId: user.id })
  })

  app.get('/api/rooms/:code/messages', async (req, reply) => {
    const code = roomCodeParam(req)
    const user = await requireUser(req, reply)
    if (!user) return reply
    const room = await loadRoom(code)
    await ensureRoomOpen(room)
    await requireRoomMember(room, user.id)
    const rows = await listRoomMessages(room.id, 100)
    return { messages: rows.map(publicRoomMessage) }
  })

  app.post('/api/rooms/:code/messages', async (req, reply) => {
    const code = roomCodeParam(req)
    const user = await requireUser(req, reply)
    if (!user) return reply
    const room = await loadRoom(code)
    await ensureRoomOpen(room)
    await requireRoomMember(room, user.id)

    const rawText = (req.body as { text?: unknown } | null)?.text
    const text = typeof rawText === 'string' ? stripSpace(rawText) : ''
    if (!text) throw new HttpError(400, 'Message text is required', 'VALIDATION')
    if (text.length > config.chatMaxLength) {
      throw new HttpError(400, `Message must be ${config.chatMaxLength} characters or fewer`, 'VALIDATION')
    }

    const verdict = await moderateMessage(text)
    if (!verdict.allowed) {
      throw new HttpError(422, 'Message blocked by moderation', 'MODERATION_BLOCKED', { category: verdict.category })
    }

    const limit = await checkRateLimit(
      `krik:rl:roomchat:${room.id}:${user.id}`,
      config.chatMaxMessages,
      config.chatWindowMs,
    )
    if (!limit.allowed) {
      reply.header('Retry-After', String(limit.retryAfterSeconds))
      throw new HttpError(
        429,
        `Slow down for a second. Try again in ${limit.retryAfterSeconds} second${limit.retryAfterSeconds === 1 ? '' : 's'}.`,
        'RATE_LIMITED',
        { retryAfterSeconds: limit.retryAfterSeconds },
      )
    }

    const row = await insertRoomMessage(room.id, user, text)
    const message = publicRoomMessage(row)
    await deps.bus.publish({
      type: 'room',
      roomId: room.id,
      roomCode: room.code,
      event: { type: 'room_message', message },
    })
    reply.code(201).send({ message })
  })
}
