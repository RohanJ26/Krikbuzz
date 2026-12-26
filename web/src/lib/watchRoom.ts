import { useEffect, useState } from 'react'

export type WatchedRoom = { code: string; name: string }

const KEY = 'krikbuzz.watchRoom'
const EVENT = 'krikbuzz:watch-room'
const CODE_RE = /^[A-Za-z0-9_-]{8,32}$/

export function readWatchedRoom(): WatchedRoom | null {
  try {
    const raw = window.localStorage.getItem(KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<WatchedRoom> | null
    if (parsed && typeof parsed.code === 'string' && CODE_RE.test(parsed.code)) {
      const name = typeof parsed.name === 'string' && parsed.name.trim() ? parsed.name.trim().slice(0, 60) : 'Watch party'
      return { code: parsed.code, name }
    }
  } catch {
    // Storage can be blocked; no background room watch then.
  }
  return null
}

export function writeWatchedRoom(room: WatchedRoom | null): void {
  try {
    if (room) window.localStorage.setItem(KEY, JSON.stringify(room))
    else window.localStorage.removeItem(KEY)
  } catch {
    // Storage can be unavailable; the in-memory event still notifies listeners.
  }
  window.dispatchEvent(new Event(EVENT))
}

export function clearWatchedRoom(code?: string): void {
  const current = readWatchedRoom()
  if (!current) return
  if (!code || current.code === code) writeWatchedRoom(null)
}

export function useWatchedRoom(): WatchedRoom | null {
  const [room, setRoom] = useState<WatchedRoom | null>(() => readWatchedRoom())
  useEffect(() => {
    const sync = () => setRoom(readWatchedRoom())
    window.addEventListener(EVENT, sync)
    window.addEventListener('storage', sync)
    return () => {
      window.removeEventListener(EVENT, sync)
      window.removeEventListener('storage', sync)
    }
  }, [])
  return room
}
