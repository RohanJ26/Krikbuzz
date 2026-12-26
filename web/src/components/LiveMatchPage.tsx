import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { RefreshCw } from 'lucide-react'
import type { Ball } from '../types'
import type { MatchStream } from '../lib/useMatchStream'
import { MATCH_ID } from '../lib/api'
import { useGameBalls } from '../lib/useMatchData'
import { cn } from '../lib/cn'
import { Scoreboard } from './Scoreboard'
import { MatchForecast } from './MatchForecast'
import { LiveStats } from './LiveStats'
import { NextOverPanel } from './NextOverPanel'
import { CrowdCallPanel } from './CrowdCallPanel'
import { BallFeed } from './BallFeed'
import { AskPanel } from './AskPanel'
import { ChatPanel } from './ChatPanel'
import { Leaderboard } from './Leaderboard'
import { AdminPanel } from './AdminPanel'
import { ScorecardPanel } from './ScorecardPanel'
import { SquadsPanel } from './SquadsPanel'
import { OversPanel } from './OversPanel'
import { HighlightsPanel } from './HighlightsPanel'
import { PlayerStatsDialog } from './PlayerStatsDialog'

type TabId = 'live' | 'scorecard' | 'squads' | 'overs' | 'graphs' | 'highlights' | 'commentary'

const TABS: Array<{ id: TabId; label: string }> = [
  { id: 'live', label: 'Live' },
  { id: 'scorecard', label: 'Scorecard' },
  { id: 'squads', label: 'Squads' },
  { id: 'overs', label: 'Overs' },
  { id: 'graphs', label: 'Graphs' },
  { id: 'highlights', label: 'Highlights' },
  { id: 'commentary', label: 'Full Commentary' },
]

function ScoreboardSkeleton() {
  return (
    <div className="rounded-3xl border dugout border-foreground/10 p-5 sm:p-6" aria-hidden="true">
      <div className="animate-pulse space-y-5">
        <div className="space-y-2">
          <div className="h-2.5 w-40 rounded bg-surface-2" />
          <div className="h-5 w-64 max-w-full rounded bg-surface-2" />
          <div className="h-3 w-48 rounded bg-surface-2/70" />
        </div>
        <div className="flex items-end justify-between gap-4">
          <div className="space-y-2">
            <div className="h-3 w-36 rounded bg-surface-2/70" />
            <div className="h-14 w-44 rounded-xl bg-surface-2" />
            <div className="h-3 w-48 rounded bg-surface-2/70" />
          </div>
          <div className="h-16 w-20 rounded-xl bg-surface-2" />
        </div>
        <div className="h-24 rounded-2xl bg-background/60" />
        <div className="flex gap-2">
          <div className="h-7 w-40 rounded-full bg-surface-2/80" />
          <div className="h-7 w-32 rounded-full bg-surface-2/80" />
        </div>
      </div>
      <span className="sr-only">Loading the live match centre…</span>
    </div>
  )
}

function ScoreboardError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="rounded-3xl border border-primary/40 bg-surface p-6 text-center sm:p-8">
      <p className="font-display text-lg font-bold text-foreground">The match centre could not connect</p>
      <p className="mx-auto mt-1.5 max-w-md text-sm leading-relaxed text-muted">{message}</p>
      <button
        type="button"
        onClick={onRetry}
        className="mt-4 inline-flex h-10 items-center gap-2 rounded-xl bg-primary px-4 text-sm font-bold text-primary-foreground transition hover:brightness-110"
      >
        <RefreshCw className="size-4" aria-hidden="true" />
        Try again
      </button>
    </div>
  )
}

export function LiveMatchPage({
  stream,
  onRequireAuth,
}: {
  stream: MatchStream
  onRequireAuth: () => void
}) {
  const { match, live, loaded, loadError, balls } = stream
  const [tab, setTab] = useState<TabId>('live')
  const [selectedPlayer, setSelectedPlayer] = useState<string | null>(null)
  const [summarySticky, setSummarySticky] = useState(false)
  const tabListRef = useRef<HTMLDivElement>(null)
  const scoreboardRef = useRef<HTMLDivElement>(null)
  const closePlayer = useCallback(() => setSelectedPlayer(null), [])

  // The floating score bar never shows at the top of the page: on Live it waits
  // for the big scoreboard card to scroll behind the app header, and on every
  // other tab it waits for the tab strip itself to scroll away so the tabs stay
  // tappable.
  useEffect(() => {
    if (!match || !live) {
      setSummarySticky(false)
      return
    }
    let frame = 0
    const update = () => {
      frame = 0
      const anchor = tab === 'live' ? scoreboardRef.current : tabListRef.current
      if (!anchor) {
        setSummarySticky(false)
        return
      }
      const headerHeight =
        Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--app-header-h')) || 0
      setSummarySticky(anchor.getBoundingClientRect().bottom <= headerHeight + 12)
    }
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update)
    }
    update()
    window.addEventListener('scroll', schedule, { passive: true })
    window.addEventListener('resize', schedule)
    return () => {
      if (frame) cancelAnimationFrame(frame)
      window.removeEventListener('scroll', schedule)
      window.removeEventListener('resize', schedule)
    }
  }, [tab, loaded, match?.id])
  const gameBallsRes = useGameBalls(match?.id ?? MATCH_ID, live?.cycle ?? 1)
  const gameBalls = useMemo(() => {
    const cycle = live?.cycle
    if (cycle == null) return [] as Ball[]
    const map = new Map<number, Ball>()
    for (const ball of gameBallsRes.data?.balls ?? []) {
      if (ball.cycle === cycle) map.set(ball.seq, ball)
    }
    for (const ball of balls) {
      if (ball.cycle !== cycle) continue
      const previous = map.get(ball.seq)
      map.set(
        ball.seq,
        previous
          ? {
              ...previous,
              ...ball,
              commentary: ball.commentary ?? previous.commentary ?? null,
              commentaryEngine: ball.commentaryEngine ?? previous.commentaryEngine,
            }
          : ball,
      )
    }
    return Array.from(map.values()).sort((a, b) => a.seq - b.seq)
  }, [gameBallsRes.data, balls, live?.cycle])

  if (!match || !live) {
    if (loadError) return <ScoreboardError message={loadError} onRetry={stream.reconnect} />
    return <ScoreboardSkeleton />
  }

  const batsShort = live.battingTeam === match.teamA ? match.teamAShort : match.teamBShort
  const inningsLabel = live.innings === 1 ? '1st innings' : '2nd innings'
  const runsNeeded = live.target != null ? live.target - live.runs : null
  const ballsLeft = Math.max(0, match.oversPerInnings * 6 - live.legalBalls)
  const ballKey = `${live.cycle}-${live.innings}-${balls.length}`

  const onTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    let next = index
    if (event.key === 'ArrowRight') next = (index + 1) % TABS.length
    else if (event.key === 'ArrowLeft') next = (index - 1 + TABS.length) % TABS.length
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = TABS.length - 1
    else return
    event.preventDefault()
    const nextTab = TABS[next]
    setTab(nextTab.id)
    tabListRef.current?.querySelector<HTMLButtonElement>(`#match-tab-${nextTab.id}`)?.focus()
  }

  const summaryVisible = summarySticky

  return (
    <div className="flex flex-col gap-4">
      <div
        aria-hidden={!summaryVisible}
        inert={!summaryVisible}
        className={cn(
          'pointer-events-none fixed inset-x-0 top-[calc(var(--app-header-h,0px)+0.5rem)] z-20 px-4 transition-all duration-200 ease-out sm:px-6',
          summaryVisible ? 'translate-y-0 opacity-100' : '-translate-y-2 opacity-0',
        )}
      >
        <section
          aria-label="Live score summary"
          className={cn(
            'dugout mx-auto w-full max-w-6xl overflow-hidden rounded-2xl border border-primary/35 shadow-lg shadow-black/30',
            summaryVisible && 'pointer-events-auto',
          )}
        >
        <div
          aria-hidden="true"
          className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-primary/70 to-transparent"
        />
        <div className="p-3.5 sm:p-4">
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2.5">
            <div className="flex min-w-0 items-center gap-3">
              <span
                aria-hidden="true"
                className="grid size-10 shrink-0 place-items-center rounded-lg bg-primary font-display text-[13px] font-extrabold tracking-wide text-primary-foreground"
              >
                {batsShort}
              </span>
              <div className="min-w-0">
                <p className="flex items-center gap-1.5 font-display text-[11px] font-semibold uppercase leading-none tracking-[0.18em] text-muted">
                  <span className="inline-flex items-center gap-1 text-accent">
                    <span aria-hidden="true" className="size-1.5 animate-pulse rounded-full bg-accent" />
                    Live
                  </span>
                  <span aria-hidden="true" className="text-line">
                    ·
                  </span>
                  Game {live.cycle} · {inningsLabel}
                </p>
                <p className="mt-0.5 flex flex-wrap items-baseline gap-x-2 font-display">
                  <span className="truncate text-xs font-semibold text-muted">{live.battingTeam}</span>
                  <span key={`${live.cycle}-${live.innings}-${live.runs}-${live.wickets}`} className="text-2xl font-extrabold leading-none text-foreground tabular">
                    {live.runs}
                    <span className="text-primary">/{live.wickets}</span>
                  </span>
                  <span className="text-[11px] font-medium text-muted tabular">
                    ({live.overs}/{match.oversPerInnings} ov)
                  </span>
                </p>
              </div>
            </div>

            <p className="text-right text-[11px] leading-snug text-muted tabular">
              {runsNeeded != null && live.target != null ? (
                runsNeeded <= 0 ? (
                  <span className="font-semibold text-accent">Target chased</span>
                ) : (
                  <>
                    Need <span className="font-bold text-foreground">{runsNeeded}</span> off{' '}
                    <span className="font-bold text-foreground">{ballsLeft}</span>
                    <span className="block text-[10px]">
                      Target {live.target}
                      {live.requiredRate != null && (
                        <>
                          {' '}
                          · RRR <span className="font-semibold text-foreground">{live.requiredRate.toFixed(2)}</span>
                        </>
                      )}
                    </span>
                  </>
                )
              ) : (
                <>
                  CRR <span className="font-bold text-foreground">{live.runRate.toFixed(2)}</span>
                </>
              )}
            </p>
          </div>
        </div>
        </section>
      </div>

      <div
        ref={tabListRef}
        role="tablist"
        aria-label="Match sections"
        className="scroll-slim -mx-4 flex gap-1 overflow-x-auto border-b border-foreground/10 px-4 sm:mx-0 sm:px-0"
      >
        {TABS.map((item, index) => {
          const active = tab === item.id
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              id={`match-tab-${item.id}`}
              aria-selected={active}
              aria-controls={`match-panel-${item.id}`}
              tabIndex={active ? 0 : -1}
              onClick={() => setTab(item.id)}
              onKeyDown={(event) => onTabKeyDown(event, index)}
              className={cn(
                'relative inline-flex h-11 shrink-0 items-center px-3.5 font-display text-[15px] font-semibold uppercase leading-none tracking-[0.1em] whitespace-nowrap transition first:pl-1 sm:px-4 sm:text-base sm:first:pl-1',
                active ? 'text-primary' : 'text-muted hover:text-foreground',
              )}
            >
              {item.label}
              {active && (
                <span
                  aria-hidden="true"
                  className="absolute inset-x-2.5 bottom-0 h-[3px] rounded-t-full bg-primary shadow-[0_0_12px_rgba(255,212,71,0.5)]"
                />
              )}
            </button>
          )
        })}
      </div>

      <div
        role="tabpanel"
        id={`match-panel-${tab}`}
        aria-labelledby={`match-tab-${tab}`}
        tabIndex={0}
        className="focus-visible:outline-offset-4"
      >
        {tab === 'live' && (
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_370px] lg:items-start lg:gap-6">
            <div className="flex min-w-0 flex-col gap-4">
              <div ref={scoreboardRef} className="min-w-0">
                <Scoreboard
                  match={match}
                  live={live}
                  balls={gameBalls}
                  scorecard={stream.scorecard}
                  onSelectPlayer={setSelectedPlayer}
                />
              </div>
              <MatchForecast matchId={match.id} live={live} />
              <NextOverPanel matchId={match.id} live={live} onRequireAuth={onRequireAuth} />
              <CrowdCallPanel
                matchId={match.id}
                live={live}
                crowdTick={stream.crowdTick}
                onRequireAuth={onRequireAuth}
              />
            </div>
            <div className="flex min-w-0 flex-col gap-4">
              <AskPanel />
              <ChatPanel messages={stream.chat} onMessage={stream.ingestChat} onRequireAuth={onRequireAuth} />
              <Leaderboard entries={stream.leaderboard} />
              <AdminPanel simulationEnabled={live.simulationEnabled} />
            </div>
          </div>
        )}

        {tab === 'scorecard' && (
          <div className="mx-auto w-full max-w-4xl">
            <ScorecardPanel
              matchId={match.id}
              match={match}
              refreshKey={tab === 'scorecard' ? ballKey : null}
              onSelectPlayer={setSelectedPlayer}
            />
          </div>
        )}

        {tab === 'squads' && (
          <div className="mx-auto w-full max-w-4xl">
            <SquadsPanel
              matchId={match.id}
              refreshKey={tab === 'squads' ? ballKey : null}
              onSelectPlayer={setSelectedPlayer}
            />
          </div>
        )}

        {tab === 'overs' && (
          <div className="mx-auto w-full max-w-4xl">
            <OversPanel balls={gameBalls} match={match} live={live} />
          </div>
        )}

        {tab === 'graphs' && (
          <div className="mx-auto w-full max-w-4xl">
            {stream.progress ? (
              <LiveStats progress={stream.progress} />
            ) : (
              <div className="rounded-2xl border border-dashed border-line px-4 py-8 text-center">
                <p className="font-display text-sm font-semibold text-foreground">Charts are warming up</p>
                <p className="mt-1 text-sm text-muted">The score worm and run-rate graphs start with the first ball.</p>
              </div>
            )}
          </div>
        )}

        {tab === 'highlights' && (
          <div className="mx-auto w-full max-w-4xl">
            <HighlightsPanel balls={gameBalls} match={match} cycle={live.cycle} />
          </div>
        )}

        {tab === 'commentary' && (
          <div className="mx-auto w-full max-w-4xl">
            <BallFeed
              balls={gameBalls}
              loaded={loaded || gameBalls.length > 0}
              loadError={loadError}
              onRetry={stream.reconnect}
              eyebrow="Full commentary"
              title="Every ball, ball by ball"
            />
          </div>
        )}
      </div>

      <PlayerStatsDialog name={selectedPlayer} onClose={closePlayer} />
    </div>
  )
}
