import { useCallback, useEffect, useRef, useState } from 'react'
import type { Ball, MatchInfo } from '../types'
import type { Route } from './useRoute'
import { playAlertSound, unlockAlertAudio } from './alertSound'
import {
  notificationPermission,
  requestNotificationPermission,
  showSystemNotification,
  type NotificationPermissionState,
} from './notify'
import type { RoomAlertEvent } from './useRoomWatch'

export type AlertToast = RoomAlertEvent

const PREFERENCE_KEY = 'krikbuzz.wicketAlerts'

function storedEnabled(): boolean {
  try {
    return window.localStorage.getItem(PREFERENCE_KEY) === '1'
  } catch {
    return false
  }
}

type BallAlert = 'wicket' | 'six' | 'four'

function classifyBall(ball: Ball): BallAlert | null {
  if (ball.isWicket) return 'wicket'
  if (ball.runsBat === 6) return 'six'
  if (ball.runsBat === 4) return 'four'
  return null
}

function isPassive(pipActive: boolean): boolean {
  return document.visibilityState === 'hidden' || pipActive
}

export function useMatchAlerts({
  latestBall,
  match,
  pipActive,
  roomAlert,
  route,
  userId,
}: {
  latestBall: Ball | null
  match: MatchInfo | null
  pipActive: boolean
  roomAlert: RoomAlertEvent | null
  route: Route
  userId: string | null
}) {
  const [enabled, setEnabled] = useState(storedEnabled)
  const [permission, setPermission] = useState<NotificationPermissionState>(() => notificationPermission())
  const [toasts, setToasts] = useState<AlertToast[]>([])

  const enabledRef = useRef(enabled)
  enabledRef.current = enabled
  const pipRef = useRef(pipActive)
  pipRef.current = pipActive
  const routeRef = useRef(route)
  routeRef.current = route
  const matchRef = useRef(match)
  matchRef.current = match
  const userIdRef = useRef(userId)
  userIdRef.current = userId
  const lastSeqRef = useRef<number | null>(null)
  const seenRoomRef = useRef<Set<number>>(new Set())

  useEffect(() => {
    const unlock = () => unlockAlertAudio()
    const events: Array<keyof WindowEventMap> = ['pointerdown', 'touchstart', 'keydown']
    for (const event of events) window.addEventListener(event, unlock, { passive: true })
    return () => {
      for (const event of events) window.removeEventListener(event, unlock)
    }
  }, [])

  const toggle = useCallback(async () => {
    unlockAlertAudio()
    if (enabledRef.current) {
      enabledRef.current = false
      setEnabled(false)
      try {
        window.localStorage.setItem(PREFERENCE_KEY, '0')
      } catch {
        // Storage can be unavailable; the toggle still works for this session.
      }
      return
    }
    let current = notificationPermission()
    if (current === 'default') current = await requestNotificationPermission()
    setPermission(current)
    enabledRef.current = true
    setEnabled(true)
    try {
      window.localStorage.setItem(PREFERENCE_KEY, '1')
    } catch {
      // Ignore.
    }
    playAlertSound('message')
  }, [])

  useEffect(() => {
    if (!latestBall) return
    const previous = lastSeqRef.current
    if (previous == null) {
      lastSeqRef.current = latestBall.seq
      return
    }
    if (latestBall.seq <= previous) return
    lastSeqRef.current = latestBall.seq
    if (!enabledRef.current || !isPassive(pipRef.current)) return

    const kind = classifyBall(latestBall)
    if (!kind) return

    const info = matchRef.current
    const scoreLine = `${info?.teamA ?? 'Krikbuzz'} — ${latestBall.score.runs}/${latestBall.score.wickets} after ${latestBall.score.overs} overs`
    if (kind === 'wicket') {
      playAlertSound('wicket')
      void showSystemNotification(`Wicket! ${latestBall.batter} ${latestBall.wicketType ?? 'out'}`, {
        body: `${latestBall.bowler} strikes · ${scoreLine}`,
        tag: `krikbuzz-wicket-${latestBall.seq}`,
        url: '/#/live',
      })
    } else if (kind === 'six') {
      playAlertSound('six')
      void showSystemNotification(`SIX! ${latestBall.batter}`, {
        body: `${latestBall.bowler} is launched over the rope · ${scoreLine}`,
        tag: `krikbuzz-six-${latestBall.seq}`,
        url: '/#/live',
      })
    } else {
      playAlertSound('four')
      void showSystemNotification(`FOUR! ${latestBall.batter}`, {
        body: `${latestBall.bowler} finds the fence · ${scoreLine}`,
        tag: `krikbuzz-four-${latestBall.seq}`,
        url: '/#/live',
      })
    }
  }, [latestBall])

  useEffect(() => {
    if (!roomAlert) return
    if (seenRoomRef.current.has(roomAlert.key)) return
    seenRoomRef.current.add(roomAlert.key)
    if (seenRoomRef.current.size > 300) {
      const keep = Array.from(seenRoomRef.current).slice(-150)
      seenRoomRef.current = new Set(keep)
    }
    if (!enabledRef.current) return
    if (roomAlert.message.userId && roomAlert.message.userId === userIdRef.current) return

    const { message, roomName, code } = roomAlert
    const routeNow = routeRef.current
    const insideThatRoom = routeNow.name === 'room' && routeNow.code === code

    if (isPassive(pipRef.current)) {
      playAlertSound('message')
      void showSystemNotification(`${message.userName} · ${roomName}`, {
        body: message.text,
        tag: `krikbuzz-room-${message.id}`,
        url: `/#/room/${code}`,
      })
      return
    }
    if (insideThatRoom) return
    playAlertSound('message')
    setToasts((previous) => [...previous.slice(-2), roomAlert])
  }, [roomAlert])

  const dismissToast = useCallback((key: number) => {
    setToasts((previous) => previous.filter((toast) => toast.key !== key))
  }, [])

  return {
    supported: true,
    enabled,
    permission,
    toggle,
    toasts,
    dismissToast,
  }
}
