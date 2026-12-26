import { useCallback, useEffect, useRef, useState } from 'react'
import { useAuth } from './lib/auth'
import { MATCH_ID } from './lib/api'
import { useMatchStream } from './lib/useMatchStream'
import { useRoute } from './lib/useRoute'
import { useMatchAlerts } from './lib/useMatchAlerts'
import { useRoomWatch } from './lib/useRoomWatch'
import { usePictureInPicture } from './lib/usePictureInPicture'
import { Header } from './components/Header'
import { AuthModal } from './components/AuthModal'
import { SummaryDialog } from './components/SummaryDialog'
import { OverToast } from './components/OverToast'
import { MatchCentre } from './components/MatchCentre'
import { ArchiveGame } from './components/ArchiveGame'
import { PartyHub } from './components/PartyHub'
import { RoomPage } from './components/RoomPage'
import { LiveMatchPage } from './components/LiveMatchPage'
import { ScorePipHost } from './components/ScorePipHost'
import { AlertToasts } from './components/AlertToasts'

export default function App() {
  const stream = useMatchStream()
  const route = useRoute()
  const { user, token, ready, logout } = useAuth()
  const [authOpen, setAuthOpen] = useState(false)
  const openAuth = useCallback(() => setAuthOpen(true), [])
  const closeAuth = useCallback(() => setAuthOpen(false), [])

  const { match, live } = stream
  const latestBall = stream.balls.length > 0 ? stream.balls[stream.balls.length - 1] : null
  const pip = usePictureInPicture()
  const roomAlert = useRoomWatch(user?.id ?? null, token, ready)
  const alerts = useMatchAlerts({
    latestBall,
    match,
    pipActive: pip.active,
    roomAlert,
    route,
    userId: user?.id ?? null,
  })

  const routeRef = useRef(route)
  routeRef.current = route
  const pipRef = useRef(pip)
  pipRef.current = pip
  const canFloatRef = useRef(false)
  canFloatRef.current = Boolean(match && live)
  const wasPipActiveRef = useRef(false)
  const dismissedWhileHiddenRef = useRef(false)

  // If the fan closes the PiP window themselves while the tab is in the
  // background, don't re-open it until they come back and leave again.
  useEffect(() => {
    if (pip.active) {
      wasPipActiveRef.current = true
      return
    }
    if (!wasPipActiveRef.current) return
    wasPipActiveRef.current = false
    if (document.visibilityState === 'hidden') dismissedWhileHiddenRef.current = true
  }, [pip.active])

  const openMatchFromWidget = useCallback(() => {
    if (routeRef.current.name !== 'live') window.location.hash = '#/live'
    pipRef.current.close()
    try {
      window.focus()
    } catch {
      // Some browsers block programmatic focus; the hash change still navigates.
    }
  }, [])

  useEffect(() => {
    if (!pip.supported) return
    const mediaSession =
      typeof navigator !== 'undefined'
        ? (navigator.mediaSession as unknown as
            | { setActionHandler?: (action: string, handler: (() => void) | null) => void }
            | undefined)
        : undefined

    // Chrome can invoke this action when the tab is hidden and PiP is allowed;
    // it grants a scoped token that lets requestWindow() run off the gesture.
    const enterPip = () => {
      if (dismissedWhileHiddenRef.current) return
      void pipRef.current.open()
    }
    try {
      mediaSession?.setActionHandler?.('enterpictureinpicture', enterPip)
    } catch {
      // Media Session PiP actions are optional.
    }

    const onVisibilityChange = () => {
      const current = pipRef.current
      if (document.visibilityState === 'hidden') {
        if (canFloatRef.current && !current.active && !dismissedWhileHiddenRef.current) {
          void current.open()
        }
      } else {
        // Back on the tab: drop the floating window right away so it never
        // sits over the page, and arm the next tab switch to open it again.
        // Calling close() unconditionally also cancels an open still in flight.
        dismissedWhileHiddenRef.current = false
        current.close()
      }
    }
    document.addEventListener('visibilitychange', onVisibilityChange)
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange)
      try {
        mediaSession?.setActionHandler?.('enterpictureinpicture', null)
      } catch {
        // Ignore unsupported handlers during teardown.
      }
    }
  }, [pip.supported, pip.open, pip.close])

  useEffect(() => {
    if (route.name === 'hub') document.title = 'Krikbuzz Live — Match Centre & Archive'
    else if (route.name === 'live') {
      if (match && live) {
        const battingShort = live.battingTeam === match.teamA ? match.teamAShort : match.teamBShort
        document.title = `${battingShort} ${live.runs}/${live.wickets} (${live.overs}) — Krikbuzz Live`
      } else {
        document.title = 'Live — Meteors vs Chargers · Krikbuzz'
      }
    } else if (route.name === 'party') document.title = 'Watch parties — Krikbuzz Live'
    else if (route.name === 'room') document.title = 'Watch party — Krikbuzz Live'
    else document.title = 'Match archive — Krikbuzz Live'
  }, [route, match, live])

  return (
    <div className="flex min-h-dvh flex-col">
      <Header
        status={stream.status}
        catchUp={stream.catchUp}
        user={user}
        authReady={ready}
        alertsSupported={alerts.supported}
        alertsEnabled={alerts.enabled}
        route={route}
        match={match}
        live={live}
        onToggleAlerts={() => void alerts.toggle()}
        onSignIn={openAuth}
        onSignOut={logout}
      />

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 pb-14 pt-4 sm:px-6">
        {route.name === 'hub' && <MatchCentre stream={stream} />}

        {route.name === 'party' && <PartyHub onRequireAuth={openAuth} />}

        {route.name === 'room' && (
          <RoomPage key={route.code} code={route.code} stream={stream} onRequireAuth={openAuth} />
        )}

        {route.name === 'archive' && (
          <ArchiveGame
            key={route.game}
            matchId={MATCH_ID}
            gameNumber={route.game}
            liveCycle={live?.cycle ?? null}
          />
        )}

        {route.name === 'live' && <LiveMatchPage stream={stream} onRequireAuth={openAuth} />}
      </main>

      <footer className="border-t border-foreground/10 px-4 py-5 text-center text-xs leading-relaxed text-muted">
        Krikbuzz Live — the demo match loops non-stop, with a fresh delivery every 2.5 seconds. Switch tabs or apps
        and the live score pops into Picture-in-Picture on its own, closing again the moment you return to the tab. Get
        sound alerts
        for fours, sixes, wickets and room messages, and dig into every player&apos;s tournament numbers.
      </footer>

      {authOpen && <AuthModal onClose={closeAuth} />}
      {route.name === 'live' && stream.summary && (
        <SummaryDialog summary={stream.summary} match={match} onClose={stream.dismissSummary} />
      )}
      {route.name === 'live' && <OverToast result={stream.overResult} onDismiss={stream.dismissOverResult} />}

      <ScorePipHost stream={stream} pip={pip} onOpenMatch={openMatchFromWidget} roomAlert={roomAlert} />
      <AlertToasts toasts={alerts.toasts} onDismiss={alerts.dismissToast} />
    </div>
  )
}
