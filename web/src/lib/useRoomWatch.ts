import { useEffect, useState } from 'react'
import type { RoomMessage } from '../types'
import { ApiError, api } from './api'
import { useWatchedRoom, writeWatchedRoom } from './watchRoom'

export type RoomAlertEvent = {
  key: number
  code: string
  roomName: string
  message: RoomMessage
}

type RoomEvent = {
  type?: string
  message?: RoomMessage
  code?: string
}

export function useRoomWatch(userId: string | null, token: string | null, ready: boolean): RoomAlertEvent | null {
  const watched = useWatchedRoom()
  const [alert, setAlert] = useState<RoomAlertEvent | null>(null)
  const watchedCode = watched?.code ?? null
  const watchedName = watched?.name ?? ''

  useEffect(() => {
    if (!ready || !token || !userId || !watchedCode) return
    const code = watchedCode
    const roomName = watchedName
    let disposed = false
    let socket: WebSocket | null = null
    let retryTimer: number | undefined
    let attempt = 0

    const handleEvent = (event: RoomEvent) => {
      switch (event.type) {
        case 'room_message': {
          const message = event.message
          if (message && message.userId !== userId) {
            setAlert({ key: message.id, code, roomName, message })
          }
          break
        }
        case 'room_closed':
        case 'room_access_revoked':
          writeWatchedRoom(null)
          break
        case 'room_error':
          if (event.code === 'NOT_A_MEMBER' || event.code === 'ROOM_NOT_FOUND') {
            writeWatchedRoom(null)
          }
          break
        default:
          break
      }
    }

    const scheduleRetry = (delay: number) => {
      retryTimer = window.setTimeout(() => void connect(), delay)
    }

    const connect = async () => {
      if (disposed) return
      try {
        const access = await api.roomAccess(code)
        if (disposed) return
        if (access.viewer !== 'host' && access.viewer !== 'member') {
          writeWatchedRoom(null)
          return
        }
        const { ticket } = await api.roomTicket(code)
        if (disposed) return
        const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
        const params = new URLSearchParams({ room: code, ticket })
        const ws = new WebSocket(`${protocol}//${window.location.host}/ws?${params.toString()}`)
        socket = ws

        ws.onopen = () => {
          if (!disposed) attempt = 0
        }
        ws.onmessage = (message) => {
          if (disposed) return
          try {
            const event = JSON.parse(String(message.data)) as RoomEvent
            if (event && typeof event.type === 'string') handleEvent(event)
          } catch {
            // Ignore malformed frames.
          }
        }
        ws.onclose = (event) => {
          if (disposed || socket !== ws) return
          socket = null
          if (event.code === 4403 || event.code === 4404 || event.code === 4410) {
            writeWatchedRoom(null)
            return
          }
          attempt += 1
          scheduleRetry(event.code === 4401 ? 600 : Math.min(800 * 2 ** Math.min(attempt - 1, 3), 5000))
        }
        ws.onerror = () => {
          try {
            ws.close()
          } catch {
            // Already closed.
          }
        }
      } catch (err) {
        if (disposed) return
        if (err instanceof ApiError) {
          if (err.status === 403 || err.status === 404 || err.status === 410) {
            writeWatchedRoom(null)
            return
          }
          if (err.status === 401) return
        }
        attempt += 1
        scheduleRetry(Math.min(800 * 2 ** Math.min(attempt, 3), 5000))
      }
    }

    void connect()

    return () => {
      disposed = true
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
  }, [watchedCode, watchedName, ready, token, userId])

  useEffect(() => {
    if (!userId) setAlert(null)
  }, [userId])

  return alert
}
