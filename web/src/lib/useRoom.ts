import { useCallback, useEffect, useRef, useState } from 'react'
import type { RoomInfo, RoomJoinRequest, RoomMember, RoomMessage } from '../types'
import { ApiError, api } from './api'
import { useAuth } from './auth'

export type RoomPhase =
  | 'loading'
  | 'error'
  | 'anonymous'
  | 'none'
  | 'pending'
  | 'declined'
  | 'admitted'
  | 'closed'
  | 'removed'
  | 'not_found'

export type TypingUser = { id: string; name: string }

type RoomServerEvent =
  | {
      type: 'room_state'
      room: RoomInfo
      you: { userId: string; role: 'host' | 'member' }
      members: RoomMember[]
      onlineUserIds: string[]
      messages: RoomMessage[]
      requests: RoomJoinRequest[]
    }
  | { type: 'room_message'; message: RoomMessage }
  | { type: 'room_member_joined'; member: RoomMember }
  | { type: 'room_member_left'; userId: string; removed?: boolean }
  | { type: 'room_presence'; onlineUserIds: string[] }
  | { type: 'room_request'; request: RoomJoinRequest }
  | { type: 'room_request_resolved'; requestId: number; userId: string; status: string }
  | { type: 'room_typing'; user: TypingUser }
  | { type: 'room_closed' }
  | { type: 'room_access_revoked'; reason?: string }
  | { type: 'room_error'; code?: string; error?: string }
  | { type: 'pong'; t: number }

function sortMessages(list: RoomMessage[]): RoomMessage[] {
  return list.sort((a, b) => a.id - b.id).slice(-150)
}

export function useRoom(code: string) {
  const { user, token, ready } = useAuth()
  const [phase, setPhase] = useState<RoomPhase>('loading')
  const [room, setRoom] = useState<RoomInfo | null>(null)
  const [role, setRole] = useState<'host' | 'member' | null>(null)
  const [members, setMembers] = useState<RoomMember[]>([])
  const [messages, setMessages] = useState<RoomMessage[]>([])
  const [requests, setRequests] = useState<RoomJoinRequest[]>([])
  const [online, setOnline] = useState<string[]>([])
  const [typing, setTyping] = useState<TypingUser[]>([])
  const [connected, setConnected] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [refreshKey, setRefreshKey] = useState(0)

  const socketRef = useRef<WebSocket | null>(null)
  const typingTimers = useRef(new Map<string, number>())
  const lastTypingSent = useRef(0)

  const clearTyping = useCallback(() => {
    for (const timer of typingTimers.current.values()) window.clearTimeout(timer)
    typingTimers.current.clear()
    setTyping([])
  }, [])

  const ingestMessage = useCallback((message: RoomMessage) => {
    setMessages((previous) => {
      const map = new Map(previous.map((item) => [item.id, item]))
      map.set(message.id, message)
      return sortMessages(Array.from(map.values()))
    })
  }, [])

  const handleActionError = useCallback((err: unknown) => {
    if (err instanceof ApiError) {
      if (err.status === 410 || err.code === 'ROOM_CLOSED') {
        const closedRoom = err.extra?.room as RoomInfo | undefined
        if (closedRoom) setRoom(closedRoom)
        setPhase('closed')
        return
      }
      if (err.status === 404) {
        setPhase('not_found')
        return
      }
      if (err.status === 401) {
        setPhase('anonymous')
        return
      }
      setError(err.message)
      return
    }
    setError('Something went wrong. Check your connection and try again.')
  }, [])

  useEffect(() => {
    if (!ready) return
    let cancelled = false
    let timer: number | undefined

    const load = async () => {
      try {
        const res = await api.roomAccess(code)
        if (cancelled) return
        setRoom(res.room)
        setError(null)
        if (res.viewer === 'host' || res.viewer === 'member') {
          setRole(res.viewer)
          setMembers(res.members ?? [])
          setMessages(sortMessages(res.messages ?? []))
          setRequests(res.requests ?? [])
          setOnline(res.onlineUserIds && res.onlineUserIds.length > 0 ? res.onlineUserIds : user ? [user.id] : [])
          setPhase('admitted')
          return
        }
        setRole(null)
        if (res.viewer === 'anonymous') {
          setPhase('anonymous')
          return
        }
        if (res.viewer === 'pending') {
          setPhase('pending')
          timer = window.setTimeout(() => {
            void load()
          }, 2500)
          return
        }
        if (res.viewer === 'declined') {
          setPhase('declined')
          return
        }
        setPhase('none')
      } catch (err) {
        if (cancelled) return
        if (err instanceof ApiError) {
          if (err.status === 410 || err.code === 'ROOM_CLOSED') {
            const closedRoom = err.extra?.room as RoomInfo | undefined
            if (closedRoom) setRoom(closedRoom)
            setPhase('closed')
            return
          }
          if (err.status === 404) {
            setPhase('not_found')
            return
          }
          if (err.status === 401) {
            setPhase('anonymous')
            return
          }
          setError(err.message)
          setPhase('error')
          return
        }
        setError('Could not reach the watch party. Check your connection and try again.')
        setPhase('error')
      }
    }

    setPhase((previous) => (previous === 'admitted' ? previous : 'loading'))
    void load()

    return () => {
      cancelled = true
      if (timer) window.clearTimeout(timer)
    }
  }, [code, ready, user?.id, token, refreshKey])

  useEffect(() => {
    if (phase !== 'admitted' || !token) return
    let disposed = false
    let retryTimer: number | undefined
    let attempt = 0
    let socket: WebSocket | null = null

    const handleEvent = (event: RoomServerEvent) => {
      switch (event.type) {
        case 'room_state':
          setRoom(event.room)
          setRole(event.you.role)
          setMembers(event.members)
          setOnline(event.onlineUserIds ?? [])
          setMessages(sortMessages(event.messages ?? []))
          setRequests(event.requests ?? [])
          clearTyping()
          setConnected(true)
          break
        case 'room_message':
          if (event.message) ingestMessage(event.message)
          break
        case 'room_member_joined':
          if (event.member) {
            setMembers((previous) =>
              previous.some((member) => member.userId === event.member.userId)
                ? previous.map((member) => (member.userId === event.member.userId ? event.member : member))
                : [...previous, event.member],
            )
          }
          break
        case 'room_member_left':
          setMembers((previous) => previous.filter((member) => member.userId !== event.userId))
          if (event.userId === user?.id) setPhase('removed')
          break
        case 'room_presence':
          setOnline(event.onlineUserIds ?? [])
          break
        case 'room_request':
          if (event.request) {
            setRequests((previous) =>
              previous.some((request) => request.id === event.request.id)
                ? previous
                : [...previous, event.request],
            )
          }
          break
        case 'room_request_resolved':
          setRequests((previous) => previous.filter((request) => request.id !== event.requestId))
          break
        case 'room_typing': {
          if (!event.user || event.user.id === user?.id) break
          const { id, name } = event.user
          setTyping((previous) =>
            previous.some((item) => item.id === id) ? previous : [...previous.slice(-2), { id, name }],
          )
          const existing = typingTimers.current.get(id)
          if (existing) window.clearTimeout(existing)
          const timerId = window.setTimeout(() => {
            typingTimers.current.delete(id)
            setTyping((previous) => previous.filter((item) => item.id !== id))
          }, 3200)
          typingTimers.current.set(id, timerId)
          break
        }
        case 'room_closed':
          setPhase('closed')
          break
        case 'room_access_revoked':
          setPhase('removed')
          break
        case 'room_error':
          if (event.code !== 'INVALID_TICKET') setError(event.error ?? 'Room connection error')
          break
        default:
          break
      }
    }

    const connect = async () => {
      if (disposed) return
      let ticket: string
      try {
        const res = await api.roomTicket(code)
        ticket = res.ticket
      } catch (err) {
        if (disposed) return
        if (err instanceof ApiError) {
          if (err.status === 410 || err.code === 'ROOM_CLOSED') {
            setPhase('closed')
            return
          }
          if (err.status === 404) {
            setPhase('not_found')
            return
          }
          if (err.status === 403) {
            setPhase('removed')
            return
          }
          if (err.status === 401) {
            setPhase('anonymous')
            return
          }
        }
        attempt += 1
        retryTimer = window.setTimeout(() => void connect(), Math.min(800 * 2 ** Math.min(attempt, 3), 4000))
        return
      }
      if (disposed) return

      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
      const params = new URLSearchParams({ room: code, ticket })
      let ws: WebSocket
      try {
        ws = new WebSocket(`${protocol}//${window.location.host}/ws?${params.toString()}`)
      } catch {
        attempt += 1
        retryTimer = window.setTimeout(() => void connect(), 1000)
        return
      }
      socket = ws
      socketRef.current = ws

      ws.onopen = () => {
        if (disposed) {
          ws.close()
          return
        }
        attempt = 0
      }

      ws.onmessage = (message) => {
        if (disposed) return
        let event: RoomServerEvent
        try {
          event = JSON.parse(String(message.data)) as RoomServerEvent
        } catch {
          return
        }
        if (!event || typeof event.type !== 'string') return
        handleEvent(event)
      }

      ws.onclose = (event) => {
        if (disposed) return
        if (socketRef.current === ws) socketRef.current = null
        setConnected(false)
        if (event.code === 4403) {
          setPhase('removed')
          return
        }
        if (event.code === 4410) {
          setPhase('closed')
          return
        }
        if (event.code === 4404) {
          setPhase('not_found')
          return
        }
        attempt += 1
        retryTimer = window.setTimeout(
          () => void connect(),
          event.code === 4401 ? 400 : Math.min(800 * 2 ** Math.min(attempt - 1, 3), 4000),
        )
      }

      ws.onerror = () => {
        try {
          ws.close()
        } catch {
          // Already closed.
        }
      }
    }

    void connect()

    return () => {
      disposed = true
      if (retryTimer) window.clearTimeout(retryTimer)
      if (socketRef.current === socket) socketRef.current = null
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
      setConnected(false)
    }
  }, [phase, code, token, user?.id, clearTyping, ingestMessage])

  useEffect(() => {
    return () => {
      for (const timer of typingTimers.current.values()) window.clearTimeout(timer)
      typingTimers.current.clear()
    }
  }, [])

  const refresh = useCallback(() => setRefreshKey((key) => key + 1), [])
  const clearError = useCallback(() => setError(null), [])

  const requestJoin = useCallback(async () => {
    try {
      setError(null)
      const res = await api.requestRoomJoin(code)
      setRoom(res.room)
      setPhase('pending')
      setRefreshKey((key) => key + 1)
      return true
    } catch (err) {
      handleActionError(err)
      return false
    }
  }, [code, handleActionError])

  const notifyTyping = useCallback(() => {
    const now = Date.now()
    if (now - lastTypingSent.current < 1500) return
    const ws = socketRef.current
    if (!ws || ws.readyState !== WebSocket.OPEN) return
    lastTypingSent.current = now
    try {
      ws.send(JSON.stringify({ type: 'typing' }))
    } catch {
      // Ignore.
    }
  }, [])

  const sendMessage = useCallback(
    async (text: string) => {
      const res = await api.sendRoomMessage(code, text)
      ingestMessage(res.message)
      return res.message
    },
    [code, ingestMessage],
  )

  const decideRequest = useCallback(
    async (requestId: number, action: 'approve' | 'decline') => {
      try {
        setError(null)
        await api.decideRoomRequest(code, requestId, action)
        setRequests((previous) => previous.filter((request) => request.id !== requestId))
        return true
      } catch (err) {
        handleActionError(err)
        return false
      }
    },
    [code, handleActionError],
  )

  const removeMember = useCallback(
    async (userId: string) => {
      try {
        setError(null)
        await api.removeRoomMember(code, userId)
        return true
      } catch (err) {
        handleActionError(err)
        return false
      }
    },
    [code, handleActionError],
  )

  const leaveRoom = useCallback(async () => {
    try {
      setError(null)
      await api.leaveRoom(code)
      setPhase('removed')
      return true
    } catch (err) {
      handleActionError(err)
      return false
    }
  }, [code, handleActionError])

  const endRoom = useCallback(async () => {
    try {
      setError(null)
      await api.closeRoom(code)
      setPhase('closed')
      return true
    } catch (err) {
      handleActionError(err)
      return false
    }
  }, [code, handleActionError])

  return {
    phase,
    room,
    role,
    members,
    messages,
    requests,
    online,
    typing,
    connected,
    error,
    clearError,
    refresh,
    requestJoin,
    sendMessage,
    notifyTyping,
    decideRequest,
    removeMember,
    leaveRoom,
    endRoom,
  }
}
