import { useEffect, useId, useRef } from 'react'
import { RefreshCw, X } from 'lucide-react'
import type { LiveRole, PlayerStatsResponse } from '../types'
import { usePlayerStats } from '../lib/useMatchData'
import { initials } from '../lib/format'
import { cn } from '../lib/cn'

const LIVE_ROLE_LABEL: Record<LiveRole, string> = {
  striker: 'On strike',
  nonStriker: 'Non-striker',
  bowler: 'Bowling now',
}

type Tile = { label: string; value: string; hint?: string }

function StatTile({ tile, accent = false }: { tile: Tile; accent?: boolean }) {
  return (
    <div
      className={cn(
        'rounded-xl border px-3 py-2.5',
        accent ? 'border-primary/35 bg-primary/10' : 'border-foreground/10 bg-background/45',
      )}
    >
      <dt
        className={cn(
          'font-display text-[11px] font-semibold uppercase tracking-[0.14em]',
          accent ? 'text-primary' : 'text-muted',
        )}
      >
        {tile.label}
      </dt>
      <dd
        className={cn(
          'mt-0.5 font-display text-lg font-bold leading-tight tabular',
          accent ? 'text-primary' : 'text-foreground',
        )}
      >
        {tile.value}
      </dd>
      {tile.hint && <dd className="text-[10px] text-muted">{tile.hint}</dd>}
    </div>
  )
}

function BattingSection({ stats }: { stats: NonNullable<PlayerStatsResponse['batting']> }) {
  const tiles: Tile[] = [
    { label: 'Innings', value: String(stats.innings), hint: `${stats.notOuts} not out` },
    { label: 'Average', value: stats.average != null ? stats.average.toFixed(2) : '—' },
    { label: 'Strike rate', value: stats.strikeRate.toFixed(2) },
    { label: 'High score', value: String(stats.highest) },
    { label: '50s / 100s', value: `${stats.fifties} / ${stats.hundreds}` },
    { label: 'Boundaries', value: `${stats.fours}×4 · ${stats.sixes}×6`, hint: `${stats.balls} balls faced` },
  ]
  return (
    <section aria-labelledby="player-batting-title" className="rounded-2xl border dugout border-foreground/10 p-4">
      <div className="flex items-end justify-between gap-3">
        <div>
          <p id="player-batting-title" className="font-display text-[11px] font-semibold uppercase tracking-[0.2em] text-muted">
            Batting · tournament
          </p>
          <p className="mt-1 flex items-baseline gap-1.5 font-display">
            <span className="text-3xl font-extrabold leading-none text-foreground tabular">{stats.runs}</span>
            <span className="text-sm font-semibold text-muted">runs</span>
          </p>
        </div>
        <p className="text-right text-xs text-muted tabular">
          {stats.outs} dismissal{stats.outs === 1 ? '' : 's'}
          <span className="block text-[10px]">SR {stats.strikeRate.toFixed(2)}</span>
        </p>
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
        {tiles.map((tile) => (
          <StatTile key={tile.label} tile={tile} />
        ))}
      </dl>
    </section>
  )
}

function BowlingSection({ stats }: { stats: NonNullable<PlayerStatsResponse['bowling']> }) {
  const tiles: Tile[] = [
    { label: 'Innings', value: String(stats.innings), hint: `${stats.overs} overs` },
    { label: 'Economy', value: stats.economy.toFixed(2) },
    { label: 'Average', value: stats.average != null ? stats.average.toFixed(2) : '—' },
    { label: 'Strike rate', value: stats.strikeRate != null ? stats.strikeRate.toFixed(2) : '—' },
    {
      label: 'Best figures',
      value: stats.best ? `${stats.best.wickets}/${stats.best.runs}` : '—',
      hint: stats.threeWicketHauls > 0 ? `${stats.threeWicketHauls} three-wicket haul${stats.threeWicketHauls === 1 ? '' : 's'}` : undefined,
    },
    { label: 'Extras', value: `${stats.wides} wd · ${stats.noBalls} nb`, hint: `${stats.runs} runs conceded` },
  ]
  return (
    <section aria-labelledby="player-bowling-title" className="rounded-2xl border dugout border-foreground/10 p-4">
      <div className="flex items-end justify-between gap-3">
        <div>
          <p id="player-bowling-title" className="font-display text-[11px] font-semibold uppercase tracking-[0.2em] text-muted">
            Bowling · tournament
          </p>
          <p className="mt-1 flex items-baseline gap-1.5 font-display">
            <span className="text-3xl font-extrabold leading-none text-foreground tabular">{stats.wickets}</span>
            <span className="text-sm font-semibold text-muted">wicket{stats.wickets === 1 ? '' : 's'}</span>
          </p>
        </div>
        <p className="text-right text-xs text-muted tabular">
          Econ {stats.economy.toFixed(2)}
          <span className="block text-[10px]">{stats.balls} balls bowled</span>
        </p>
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
        {tiles.map((tile) => (
          <StatTile key={tile.label} tile={tile} />
        ))}
      </dl>
    </section>
  )
}

function RecentBatting({ stats }: { stats: PlayerStatsResponse }) {
  if (stats.recentBatting.length === 0) return null
  return (
    <section aria-labelledby="player-recent-batting" className="rounded-2xl border dugout border-foreground/10 p-4">
      <p id="player-recent-batting" className="font-display text-[11px] font-semibold uppercase tracking-[0.2em] text-muted">
        Recent innings
      </p>
      <ol className="mt-2 flex flex-col">
        {stats.recentBatting.map((log) => (
          <li
            key={`${log.cycle}-${log.innings}`}
            className="flex items-center justify-between gap-3 border-b border-foreground/10 py-2 text-sm last:border-b-0 last:pb-0"
          >
            <span className="min-w-0">
              <span className="font-semibold text-foreground">
                {log.runs}
                <span className="font-normal text-muted"> ({log.balls})</span>
              </span>
              <span className="ml-2 text-[11px] text-muted">
                {log.out ? 'out' : 'not out'} · {log.fours}×4, {log.sixes}×6
              </span>
            </span>
            <span className="shrink-0 text-right text-[11px] text-muted tabular">
              Game {log.cycle}
              <span className="block">SR {log.strikeRate.toFixed(1)}</span>
            </span>
          </li>
        ))}
      </ol>
    </section>
  )
}

function RecentBowling({ stats }: { stats: PlayerStatsResponse }) {
  if (stats.recentBowling.length === 0) return null
  return (
    <section aria-labelledby="player-recent-bowling" className="rounded-2xl border dugout border-foreground/10 p-4">
      <p id="player-recent-bowling" className="font-display text-[11px] font-semibold uppercase tracking-[0.2em] text-muted">
        Recent spells
      </p>
      <ol className="mt-2 flex flex-col">
        {stats.recentBowling.map((spell) => {
          const overs = `${Math.floor(spell.balls / 6)}.${spell.balls % 6}`
          return (
            <li
              key={`${spell.cycle}-${spell.innings}-bowl`}
              className="flex items-center justify-between gap-3 border-b border-foreground/10 py-2 text-sm last:border-b-0 last:pb-0"
            >
              <span className="font-semibold text-foreground tabular">
                {spell.wickets}/{spell.runs}
                <span className="ml-2 font-normal text-muted">in {overs} overs</span>
              </span>
              <span className="shrink-0 text-right text-[11px] text-muted tabular">
                Game {spell.cycle}
                <span className="block">Econ {spell.economy.toFixed(1)}</span>
              </span>
            </li>
          )
        })}
      </ol>
    </section>
  )
}

function DialogSkeleton() {
  return (
    <div className="animate-pulse space-y-3" aria-hidden="true">
      <div className="flex items-center gap-3">
        <div className="size-12 rounded-full bg-surface-2" />
        <div className="space-y-2">
          <div className="h-4 w-40 rounded bg-surface-2" />
          <div className="h-3 w-28 rounded bg-surface-2/70" />
        </div>
      </div>
      <div className="h-36 rounded-2xl bg-surface-2/60" />
      <div className="h-36 rounded-2xl bg-surface-2/40" />
      <span className="sr-only">Loading player stats…</span>
    </div>
  )
}

export function PlayerStatsDialog({ name, onClose }: { name: string | null; onClose: () => void }) {
  const titleId = useId()
  const closeRef = useRef<HTMLButtonElement>(null)
  const { data, loading, error, retry } = usePlayerStats(name)

  useEffect(() => {
    if (!name) return
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
    closeRef.current?.focus()
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      previous?.focus?.()
    }
  }, [name, onClose])

  if (!name) return null

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-background/80 backdrop-blur-sm sm:items-center sm:p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="animate-rise flex max-h-[90dvh] w-full flex-col overflow-hidden rounded-t-3xl border border-foreground/10 bg-background shadow-2xl sm:max-w-xl sm:rounded-3xl"
      >
        <header className="flex items-start justify-between gap-3 border-b border-foreground/10 bg-surface px-4 py-4 sm:px-5">
          <div className="flex min-w-0 items-center gap-3">
            <span
              aria-hidden="true"
              className="grid size-12 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-primary to-accent font-display text-lg font-extrabold text-primary-foreground"
            >
              {data ? initials(data.name) : initials(name)}
            </span>
            <div className="min-w-0">
              <p className="font-display text-[11px] font-semibold uppercase tracking-[0.2em] text-primary">Tournament profile</p>
              <h2 id={titleId} className="truncate font-display text-2xl font-bold leading-tight tracking-[0.02em] text-foreground">
                {data?.name ?? name}
              </h2>
              <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
                {data ? (
                  <>
                    <span>{data.team}</span>
                    <span aria-hidden="true">·</span>
                    <span>{data.role}</span>
                    {data.liveRole && (
                      <span className="inline-flex items-center gap-1 rounded-full border border-accent/30 bg-accent/10 px-2 py-0.5 font-display text-[10px] font-bold uppercase tracking-[0.14em] text-accent">
                        <span aria-hidden="true" className="size-1.5 animate-pulse rounded-full bg-accent" />
                        {LIVE_ROLE_LABEL[data.liveRole]}
                      </span>
                    )}
                  </>
                ) : (
                  'Loading player…'
                )}
              </p>
            </div>
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Close player stats"
            className="grid size-9 shrink-0 place-items-center rounded-full border border-line bg-background/60 text-muted transition hover:border-primary/50 hover:text-foreground"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </header>

        <div className="scroll-slim flex-1 overflow-y-auto px-4 py-4 sm:px-5">
          {loading && !data && <DialogSkeleton />}

          {error && !data && (
            <div className="rounded-2xl border border-primary/40 bg-primary/10 px-4 py-5 text-center">
              <p className="text-sm font-semibold text-foreground">Could not load player stats</p>
              <p className="mt-1 text-sm text-muted">{error}</p>
              <button
                type="button"
                onClick={retry}
                className="mt-3 inline-flex h-9 items-center gap-1.5 rounded-full bg-primary px-3.5 text-sm font-bold text-primary-foreground transition hover:brightness-110"
              >
                <RefreshCw className="size-3.5" aria-hidden="true" /> Retry
              </button>
            </div>
          )}

          {data && (
            <div className="flex flex-col gap-3">
              {data.batting && <BattingSection stats={data.batting} />}
              {data.bowling && <BowlingSection stats={data.bowling} />}
              {!data.batting && !data.bowling && (
                <p className="rounded-2xl border border-dashed border-line px-4 py-6 text-center text-sm leading-relaxed text-muted">
                  {data.name.split(' ')[0]} has not batted or bowled yet in the games still holding ball-by-ball data.
                </p>
              )}
              <RecentBatting stats={data} />
              <RecentBowling stats={data} />
              <p className="px-1 text-[11px] leading-relaxed text-muted">
                Tournament totals across {data.gamesCovered} archived game{data.gamesCovered === 1 ? '' : 's'}
                {data.firstGame != null && data.lastGame != null
                  ? ` (Game ${data.firstGame}${data.lastGame !== data.firstGame ? `–${data.lastGame}` : ''})`
                  : ''}
                .
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
