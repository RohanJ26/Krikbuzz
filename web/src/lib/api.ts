import type {
  ArchiveGameResponse,
  ArchiveResponse,
  AskResponse,
  AuthResponse,
  ChatMessage,
  ChatResponse,
  CrowdCallResponse,
  CrowdView,
  GameBallsResponse,
  LeaderboardEntry,
  MatchScorecardResponse,
  MatchSquadsResponse,
  MatchStateResponse,
  OverPrediction,
  PlayerStatsResponse,
  Forecast,
  PredictionBucket,
  PredictionView,
  RoomAccessResponse,
  RoomInfo,
  RoomJoinRequest,
  RoomListResponse,
  RoomMessage,
  RoomViewer,
  User,
} from '../types'

const TOKEN_KEY = 'krikbuzz.token'

export class ApiError extends Error {
  status: number
  code?: string
  extra?: Record<string, unknown>

  constructor(message: string, status: number, code?: string, extra?: Record<string, unknown>) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.extra = extra
  }
}

export function getStoredToken(): string | null {
  try {
    return window.localStorage.getItem(TOKEN_KEY)
  } catch {
    return null
  }
}

export function storeToken(token: string | null): void {
  try {
    if (token) window.localStorage.setItem(TOKEN_KEY, token)
    else window.localStorage.removeItem(TOKEN_KEY)
  } catch {
    // Storage can be blocked (private mode); the session still works in memory.
  }
}

type RequestOptions = {
  method?: 'GET' | 'POST'
  body?: unknown
  token?: string | null
  signal?: AbortSignal
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' }
  if (options.body !== undefined) headers['Content-Type'] = 'application/json'
  const token = options.token ?? getStoredToken()
  if (token) headers.Authorization = `Bearer ${token}`

  let response: Response
  try {
    response = await fetch(path, {
      method: options.method ?? 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: options.signal,
    })
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err
    throw new ApiError('Network unavailable. Check your connection and try again.', 0, 'NETWORK')
  }

  let payload: Record<string, unknown> | null = null
  try {
    payload = (await response.json()) as Record<string, unknown>
  } catch {
    payload = null
  }

  if (!response.ok) {
    const message =
      (typeof payload?.error === 'string' && payload.error) || `Request failed (${response.status})`
    const code = typeof payload?.code === 'string' ? payload.code : undefined
    throw new ApiError(message, response.status, code, payload ?? undefined)
  }

  return payload as T
}

export const MATCH_ID = 'demo'

export const api = {
  health: () => request<{ status: string }>('/api/health'),

  config: () => request<{ publicAppUrl: string | null }>('/api/config'),

  signup: (input: { name: string; email: string; password: string }) =>
    request<AuthResponse>('/api/auth/signup', { method: 'POST', body: input, token: null }),

  login: (input: { email: string; password: string }) =>
    request<AuthResponse>('/api/auth/login', { method: 'POST', body: input, token: null }),

  me: (token: string) => request<{ user: User }>('/api/auth/me', { token }),

  matchState: (matchId = MATCH_ID, signal?: AbortSignal) =>
    request<MatchStateResponse>(`/api/matches/${matchId}`, { signal }),

  forecast: (matchId = MATCH_ID, signal?: AbortSignal) =>
    request<Forecast>(`/api/matches/${matchId}/forecast`, { signal }),

  crowd: (matchId = MATCH_ID, signal?: AbortSignal) =>
    request<CrowdView>(`/api/matches/${matchId}/crowd`, { signal }),

  callCrowd: (questionId: number, optionId: string, matchId = MATCH_ID) =>
    request<CrowdCallResponse>(`/api/matches/${matchId}/crowd/${questionId}/call`, {
      method: 'POST',
      body: { optionId },
    }),

  prediction: (matchId = MATCH_ID, signal?: AbortSignal) =>
    request<PredictionView>(`/api/matches/${matchId}/predictions`, { signal }),

  predictOver: (
    input: { innings: number; over: number; bucket: PredictionBucket },
    matchId = MATCH_ID,
  ) =>
    request<{ prediction: OverPrediction; upcomingOver: { innings: number; over: number; label: string } }>(
      `/api/matches/${matchId}/predictions`,
      { method: 'POST', body: input },
    ),

  archive: (matchId = MATCH_ID, signal?: AbortSignal) =>
    request<ArchiveResponse>(`/api/matches/${matchId}/archive?limit=150`, { signal }),

  archiveGame: (game: number, matchId = MATCH_ID, signal?: AbortSignal) =>
    request<ArchiveGameResponse>(`/api/matches/${matchId}/archive/${game}`, { signal }),

  chatHistory: (matchId = MATCH_ID, signal?: AbortSignal) =>
    request<{ messages: ChatMessage[] }>(`/api/matches/${matchId}/chat`, { signal }),

  leaderboard: (matchId = MATCH_ID) =>
    request<{ matchId: string; leaderboard: LeaderboardEntry[] }>(`/api/matches/${matchId}/leaderboard`),

  gameBalls: (matchId = MATCH_ID, signal?: AbortSignal) =>
    request<GameBallsResponse>(`/api/matches/${matchId}/game/balls`, { signal }),

  scorecard: (matchId = MATCH_ID, signal?: AbortSignal) =>
    request<MatchScorecardResponse>(`/api/matches/${matchId}/scorecard`, { signal }),

  squads: (matchId = MATCH_ID, signal?: AbortSignal) =>
    request<MatchSquadsResponse>(`/api/matches/${matchId}/squads`, { signal }),

  playerStats: (name: string, matchId = MATCH_ID, signal?: AbortSignal) =>
    request<PlayerStatsResponse>(`/api/matches/${matchId}/players/${encodeURIComponent(name)}`, { signal }),

  sendChat: (text: string, matchId = MATCH_ID) =>
    request<ChatResponse>(`/api/matches/${matchId}/chat`, { method: 'POST', body: { text } }),

  ask: (question: string, matchId = MATCH_ID, signal?: AbortSignal) =>
    request<AskResponse>(`/api/matches/${matchId}/ask`, { method: 'POST', body: { question }, signal }),

  simulate: (action: 'start' | 'stop' | 'step', matchId = MATCH_ID) =>
    request<{ ok: boolean; action: string; simulationEnabled?: boolean; queued?: boolean }>(
      `/api/matches/${matchId}/simulate`,
      { method: 'POST', body: { action } },
    ),

  createRoom: (input: { name?: string; matchId?: string }) =>
    request<{ room: RoomInfo; viewer: RoomViewer }>('/api/rooms', { method: 'POST', body: input }),

  listRooms: () => request<RoomListResponse>('/api/rooms'),

  roomAccess: (code: string) => request<RoomAccessResponse>(`/api/rooms/${encodeURIComponent(code)}`),

  requestRoomJoin: (code: string) =>
    request<{ room: RoomInfo; request: RoomJoinRequest; viewer: RoomViewer }>(
      `/api/rooms/${encodeURIComponent(code)}/request`,
      { method: 'POST' },
    ),

  decideRoomRequest: (code: string, requestId: number, action: 'approve' | 'decline') =>
    request<{ request: RoomJoinRequest }>(`/api/rooms/${encodeURIComponent(code)}/requests/${requestId}`, {
      method: 'POST',
      body: { action },
    }),

  removeRoomMember: (code: string, userId: string) =>
    request<{ ok: boolean; userId: string }>(
      `/api/rooms/${encodeURIComponent(code)}/members/${encodeURIComponent(userId)}/remove`,
      { method: 'POST' },
    ),

  leaveRoom: (code: string) =>
    request<{ ok: boolean }>(`/api/rooms/${encodeURIComponent(code)}/leave`, { method: 'POST' }),

  closeRoom: (code: string) =>
    request<{ ok: boolean; closed: boolean }>(`/api/rooms/${encodeURIComponent(code)}/close`, { method: 'POST' }),

  roomTicket: (code: string) =>
    request<{ ticket: string; expiresInSeconds: number }>(`/api/rooms/${encodeURIComponent(code)}/ticket`, {
      method: 'POST',
    }),

  sendRoomMessage: (code: string, text: string) =>
    request<{ message: RoomMessage }>(`/api/rooms/${encodeURIComponent(code)}/messages`, {
      method: 'POST',
      body: { text },
    }),
}
