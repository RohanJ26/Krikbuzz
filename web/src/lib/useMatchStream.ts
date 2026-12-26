import { useCallback, useEffect, useReducer, useRef } from 'react'
import type {
  Ball,
  BallEvent,
  ChatMessage,
  InningsSummaryPayload,
  LeaderboardEntry,
  LiveInfo,
  MatchInfo,
  MatchProgress,
  MatchStateResponse,
  OverEndEvent,
  Scorecard,
  UpcomingOver,
} from '../types'
import { MATCH_ID, api } from './api'

export type ConnectionStatus = 'connecting' | 'live' | 'reconnecting'

export type StreamState = {
  status: ConnectionStatus
  catchUp: boolean
  loaded: boolean
  loadError: string | null
  match: MatchInfo | null
  live: LiveInfo | null
  upcomingOver: UpcomingOver | null
  scorecard: Scorecard | null
  progress: MatchProgress | null
  balls: Ball[]
  leaderboard: LeaderboardEntry[]
  chat: ChatMessage[]
  summary: InningsSummaryPayload | null
  overResult: OverEndEvent | null
  crowdTick: number
}

type ServerEvent =
  | (MatchStateResponse & { since?: number | null })
  | BallEvent
  | { type: 'commentary'; matchId: string; seq: number; text: string; engine?: string }
  | { type: 'leaderboard'; matchId: string; leaderboard: LeaderboardEntry[] }
  | { type: 'chat'; matchId: string; message: ChatMessage }
  | OverEndEvent
  | { type: 'innings_end'; matchId: string }
  | {
      type: 'innings_summary'
      matchId: string
      cycle: number
      innings: number
      summary: string
      highlights: string[]
      engine: string
    }
  | { type: 'simulation'; matchId: string; simulationEnabled: boolean; action?: string }
  | { type: 'crowd_update'; matchId: string; questionId: number; scoredCalls?: number }
  | { type: 'synced'; matchId: string; lastSeq: number }
  | { type: 'error'; error: string }
  | { type: 'pong'; t: number }

type Action =
  | { type: 'status'; status: ConnectionStatus; catchUp?: boolean }
  | { type: 'load_error'; message: string }
  | { type: 'clear_error' }
  | { type: 'state'; payload: MatchStateResponse }
  | { type: 'ball'; payload: BallEvent }
  | { type: 'commentary'; seq: number; text: string; engine?: string }
  | { type: 'leaderboard'; leaderboard: LeaderboardEntry[] }
  | { type: 'chat'; message: ChatMessage }
  | { type: 'chat_history'; messages: ChatMessage[] }
  | { type: 'over_end'; payload: OverEndEvent }
  | { type: 'summary'; payload: InningsSummaryPayload }
  | { type: 'dismiss_summary' }
  | { type: 'dismiss_over_result' }
  | { type: 'simulation'; enabled: boolean }
  | { type: 'crowd_tick' }

const MAX_BALLS = 180

const initialState: StreamState = {
  status: 'connecting',
  catchUp: false,
  loaded: false,
  loadError: null,
  match: null,
  live: null,
  upcomingOver: null,
  scorecard: null,
  progress: null,
  balls: [],
  leaderboard: [],
  chat: [],
  summary: null,
  overResult: null,
  crowdTick: 0,
}

function toBall(event: BallEvent): Ball {
  return {
    type: 'ball',
    matchId: event.matchId,
    seq: event.seq,
    cycle: event.cycle,
    innings: event.innings,
    over: event.over,
    ballInOver: event.ballInOver,
    legal: event.legal,
    runsBat: event.runsBat,
    extras: event.extras,
    extraType: event.extraType,
    totalRuns: event.totalRuns,
    runs: event.runs,
    isWicket: event.isWicket,
    wicketType: event.wicketType,
    batter: event.batter,
    nonStriker: event.nonStriker,
    bowler: event.bowler,
    label: event.label,
    score: event.score,
    commentary: event.commentary ?? null,
    commentaryEngine: event.commentaryEngine,
    createdAt: event.createdAt,
  }
}

function mergeBalls(existing: Ball[], incoming: Ball[]): Ball[] {
  if (incoming.length === 0) return existing
  const map = new Map<number, Ball>()
  for (const ball of existing) map.set(ball.seq, ball)
  for (const ball of incoming) {
    const previous = map.get(ball.seq)
    map.set(ball.seq, {
      ...previous,
      ...ball,
      commentary: ball.commentary ?? previous?.commentary ?? null,
      commentaryEngine: ball.commentaryEngine ?? previous?.commentaryEngine,
    })
  }
  return Array.from(map.values())
    .sort((a, b) => a.seq - b.seq)
    .slice(-MAX_BALLS)
}

function maxSeq(balls: Ball[]): number {
  return balls.reduce((max, ball) => Math.max(max, ball.seq), 0)
}

function reducer(state: StreamState, action: Action): StreamState {
  switch (action.type) {
    case 'status':
      return {
        ...state,
        status: action.status,
        catchUp: action.catchUp ?? (action.status === 'live' ? false : state.catchUp),
      }
    case 'load_error':
      return { ...state, loadError: action.message }
    case 'clear_error':
      return { ...state, loadError: null }
    case 'state': {
      const payload = action.payload
      const recent = payload.recentBalls ?? []
      return {
        ...state,
        loaded: true,
        loadError: null,
        match: payload.match,
        live: payload.live,
        upcomingOver: payload.upcomingOver ?? payload.live?.upcomingOver ?? null,
        scorecard: payload.scorecard,
        progress: payload.progress ?? state.progress,
        leaderboard: payload.leaderboard ?? state.leaderboard,
        balls: mergeBalls(state.balls, recent),
      }
    }
    case 'ball': {
      const event = action.payload
      const live = event.live ?? state.live
      const match = state.match && live
        ? {
            ...state.match,
            cycle: live.cycle,
            innings: live.innings,
            simulationEnabled: live.simulationEnabled,
            lastResult: live.lastResult,
            battingTeam: live.battingTeam,
            bowlingTeam: live.bowlingTeam,
          }
        : state.match
      return {
        ...state,
        balls: mergeBalls(state.balls, [toBall(event)]),
        live,
        match,
        scorecard: event.scorecard ?? state.scorecard,
        progress: event.progress ?? state.progress,
        upcomingOver: live ? live.upcomingOver : state.upcomingOver,
      }
    }
    case 'commentary':
      return {
        ...state,
        balls: state.balls.map((ball) =>
          ball.seq === action.seq
            ? { ...ball, commentary: action.text, commentaryEngine: action.engine }
            : ball,
        ),
      }
    case 'leaderboard':
      return { ...state, leaderboard: action.leaderboard }
    case 'chat':
      if (state.chat.some((message) => message.id === action.message.id)) return state
      return { ...state, chat: [...state.chat, action.message].slice(-120) }
    case 'chat_history': {
      const map = new Map<number, ChatMessage>()
      for (const message of state.chat) map.set(message.id, message)
      for (const message of action.messages) map.set(message.id, message)
      return {
        ...state,
        chat: Array.from(map.values())
          .sort((a, b) => a.id - b.id)
          .slice(-120),
      }
    }
    case 'over_end':
      return { ...state, overResult: action.payload }
    case 'summary':
      return { ...state, summary: action.payload }
    case 'dismiss_summary':
      return { ...state, summary: null }
    case 'dismiss_over_result':
      return { ...state, overResult: null }
    case 'simulation':
      return {
        ...state,
        live: state.live ? { ...state.live, simulationEnabled: action.enabled } : state.live,
        match: state.match ? { ...state.match, simulationEnabled: action.enabled } : state.match,
      }
    case 'crowd_tick':
      return { ...state, crowdTick: state.crowdTick + 1 }
    default:
      return state
  }
}

export function useMatchStream(matchId = MATCH_ID) {
  const [state, dispatch] = useReducer(reducer, initialState)
  const lastSeqRef = useRef(0)
  const lastSeqKnownRef = useRef(false)
  const [retryKey, setRetryKey] = useReducer((n: number) => n + 1, 0)

  useEffect(() => {
    let disposed = false
    let socket: WebSocket | null = null
    let retryTimer: number | undefined
    let attempt = 0
    let openedOnce = false

    const noteSeq = (seq: number) => {
      if (!Number.isFinite(seq)) return
      if (seq > lastSeqRef.current) lastSeqRef.current = seq
      lastSeqKnownRef.current = true
    }

    const controller = new AbortController()

    api
      .matchState(matchId, controller.signal)
      .then((payload) => {
        if (disposed) return
        dispatch({ type: 'state', payload })
        noteSeq(maxSeq(payload.recentBalls ?? []))
      })
      .catch((err) => {
        if (disposed || (err as Error).name === 'AbortError') return
        dispatch({ type: 'load_error', message: (err as Error).message || 'Could not load the match' })
      })

    api
      .chatHistory(matchId, controller.signal)
      .then((res) => {
        if (disposed) return
        dispatch({ type: 'chat_history', messages: res.messages ?? [] })
      })
      .catch(() => {
        // Chat history is best-effort; live messages still arrive over the socket.
      })

    const handleEvent = (event: ServerEvent) => {
      switch (event.type) {
        case 'state':
          dispatch({ type: 'state', payload: event })
          noteSeq(maxSeq(event.recentBalls ?? []))
          break
        case 'ball':
          dispatch({ type: 'ball', payload: event })
          noteSeq(event.seq)
          break
        case 'commentary':
          dispatch({ type: 'commentary', seq: event.seq, text: event.text, engine: event.engine })
          break
        case 'leaderboard':
          if (Array.isArray(event.leaderboard)) {
            dispatch({ type: 'leaderboard', leaderboard: event.leaderboard })
          }
          break
        case 'chat':
          if (event.message) dispatch({ type: 'chat', message: event.message })
          break
        case 'over_end':
          dispatch({ type: 'over_end', payload: event })
          break
        case 'innings_summary':
          dispatch({
            type: 'summary',
            payload: {
              cycle: event.cycle,
              innings: event.innings,
              summary: event.summary,
              highlights: event.highlights ?? [],
              engine: event.engine,
            },
          })
          break
        case 'simulation':
          dispatch({ type: 'simulation', enabled: Boolean(event.simulationEnabled) })
          break
        case 'crowd_update':
          dispatch({ type: 'crowd_tick' })
          break
        case 'synced':
          noteSeq(event.lastSeq)
          dispatch({ type: 'status', status: 'live', catchUp: false })
          break
        case 'error':
          dispatch({ type: 'load_error', message: event.error || 'The live feed reported an error' })
          break
        default:
          break
      }
    }

    const connect = () => {
      if (disposed) return
      const since = lastSeqKnownRef.current ? lastSeqRef.current : null
      dispatch({ type: 'status', status: openedOnce || since != null ? 'reconnecting' : 'connecting' })
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
      const params = new URLSearchParams({ matchId })
      if (since != null) params.set('since', String(since))

      let ws: WebSocket
      try {
        ws = new WebSocket(`${protocol}//${window.location.host}/ws?${params.toString()}`)
      } catch {
        attempt += 1
        retryTimer = window.setTimeout(connect, Math.min(500 * 2 ** Math.min(attempt, 3), 4000))
        return
      }
      socket = ws

      ws.onopen = () => {
        if (disposed) {
          ws.close()
          return
        }
        const catchingUp = openedOnce && since != null
        openedOnce = true
        attempt = 0
        dispatch({ type: 'status', status: 'live', catchUp: catchingUp })
      }

      ws.onmessage = (message) => {
        if (disposed) return
        let event: ServerEvent
        try {
          event = JSON.parse(String(message.data)) as ServerEvent
        } catch {
          return
        }
        if (!event || typeof event.type !== 'string') return
        handleEvent(event)
      }

      ws.onclose = () => {
        if (disposed) return
        dispatch({ type: 'status', status: openedOnce ? 'reconnecting' : 'connecting' })
        attempt += 1
        const delay = Math.min(500 * 2 ** Math.min(attempt - 1, 3), 4000)
        retryTimer = window.setTimeout(connect, delay)
      }

      ws.onerror = () => {
        try {
          ws.close()
        } catch {
          // Already closed.
        }
      }
    }

    connect()

    return () => {
      disposed = true
      controller.abort()
      if (retryTimer) window.clearTimeout(retryTimer)
      if (socket) {
        socket.onopen = null
        socket.onmessage = null
        socket.onclose = null
        socket.onerror = null
        try {
          socket.close()
        } catch {
          // Ignore.
        }
      }
    }
  }, [matchId, retryKey])

  const ingestChat = useCallback((message: ChatMessage) => dispatch({ type: 'chat', message }), [])
  const dismissSummary = useCallback(() => dispatch({ type: 'dismiss_summary' }), [])
  const dismissOverResult = useCallback(() => dispatch({ type: 'dismiss_over_result' }), [])
  const reconnect = useCallback(() => {
    dispatch({ type: 'clear_error' })
    setRetryKey()
  }, [])

  return {
    ...state,
    ingestChat,
    dismissSummary,
    dismissOverResult,
    reconnect,
  }
}

export type MatchStream = ReturnType<typeof useMatchStream>
