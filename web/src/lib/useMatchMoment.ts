import { useEffect, useRef, useState } from 'react'
import type { Ball } from '../types'

export type MatchMomentKind = 'six' | 'four' | 'wicket'

export type MatchMoment = {
  id: number
  kind: MatchMomentKind
  batter: string
  bowler: string
  wicketType: string | null
}

// The demo feed bowls every 2.5s, so the popup clears before the next delivery.
const MOMENT_VISIBLE_MS = 2100

function classifyMoment(ball: Ball): MatchMomentKind | null {
  if (ball.isWicket) return 'wicket'
  if (ball.runsBat === 6) return 'six'
  if (ball.runsBat === 4) return 'four'
  return null
}

export function useMatchMoment(balls: Ball[]): MatchMoment | null {
  const [moment, setMoment] = useState<MatchMoment | null>(null)
  const lastSeqRef = useRef<number | null>(null)

  useEffect(() => {
    const latest = balls[balls.length - 1]
    if (!latest) return
    const previous = lastSeqRef.current
    lastSeqRef.current = latest.seq
    // Seeding the first ball (and any replayed history) must not fire a popup.
    if (previous == null || latest.seq <= previous) return
    const kind = classifyMoment(latest)
    if (!kind) return
    setMoment({
      id: latest.seq,
      kind,
      batter: latest.batter,
      bowler: latest.bowler,
      wicketType: latest.wicketType,
    })
  }, [balls])

  useEffect(() => {
    if (!moment) return
    const timer = window.setTimeout(() => setMoment(null), MOMENT_VISIBLE_MS)
    return () => window.clearTimeout(timer)
  }, [moment])

  return moment
}
