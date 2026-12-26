import { useEffect, useMemo, useState } from 'react'
import type { Ball, MatchInfo } from '../types'
import {
  HIGHLIGHT_FILTERS,
  buildHighlights,
  highlightMatches,
  type Highlight,
  type HighlightFilter,
} from '../lib/highlights'
import { cn } from '../lib/cn'

function badgeClass(kind: Highlight['kind']): string {
  if (kind === 'wicket') return 'bg-primary text-primary-foreground'
  if (kind === 'four' || kind === 'six') return 'bg-accent text-accent-foreground'
  if (kind === 'fifty' || kind === 'hundred') return 'border border-primary/50 bg-primary/15 text-primary'
  return 'border border-line bg-surface-2 text-foreground'
}

function emptyCopy(filter: HighlightFilter): string {
  switch (filter) {
    case 'fours':
      return 'No fours yet in this game.'
    case 'sixes':
      return 'No sixes yet in this game.'
    case 'wickets':
      return 'No wickets have fallen yet in this game.'
    case 'fifties':
      return 'No batter has reached fifty in this game yet.'
    case 'hundreds':
      return 'No batter has reached a hundred in this game yet.'
    case 'others':
      return 'No team milestones yet in this game.'
    default:
      return 'Boundaries, wickets and milestones will collect here as the game unfolds.'
  }
}

export function HighlightsPanel({
  balls,
  match,
  cycle,
}: {
  balls: Ball[]
  match: MatchInfo
  cycle: number
}) {
  const [filter, setFilter] = useState<HighlightFilter>('all')

  useEffect(() => {
    setFilter('all')
  }, [cycle])

  const highlights = useMemo(
    () => buildHighlights(balls, cycle, { first: match.teamA, second: match.teamB }),
    [balls, cycle, match.teamA, match.teamB],
  )
  const counts = useMemo(() => {
    const result = new Map<HighlightFilter, number>()
    for (const item of HIGHLIGHT_FILTERS) {
      result.set(item.id, highlights.filter((highlight) => highlightMatches(highlight, item.id)).length)
    }
    return result
  }, [highlights])
  const visible = highlights.filter((highlight) => highlightMatches(highlight, filter))

  return (
    <div className="flex flex-col gap-3">
      <header>
        <p className="font-display text-[11px] font-semibold uppercase tracking-[0.2em] text-primary">Highlights</p>
        <h2 className="mt-1 font-display text-xl font-bold uppercase leading-tight tracking-[0.03em] text-foreground sm:text-2xl">
          Key moments · Game {cycle}
        </h2>
        <p className="mt-0.5 text-xs text-muted">Filter the big moments without scrubbing the full commentary.</p>
      </header>

      <div
        role="group"
        aria-label="Filter highlights"
        className="scroll-slim -mx-4 flex gap-1.5 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0"
      >
        {HIGHLIGHT_FILTERS.map((item) => {
          const count = counts.get(item.id) ?? 0
          const active = filter === item.id
          return (
            <button
              key={item.id}
              type="button"
              aria-pressed={active}
              onClick={() => setFilter(item.id)}
              className={cn(
                'inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-xs font-semibold transition',
                active
                  ? 'border-primary bg-primary text-primary-foreground'
                  : 'border-foreground/10 bg-surface text-muted hover:border-primary/50 hover:text-foreground',
              )}
            >
              {item.label}
              <span
                className={cn(
                  'rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular',
                  active ? 'bg-primary-foreground/15 text-primary-foreground' : 'bg-background/60 text-muted',
                )}
              >
                {count}
              </span>
            </button>
          )
        })}
      </div>

      {visible.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-line px-4 py-8 text-center">
          <p className="font-display text-sm font-semibold text-foreground">Nothing here yet</p>
          <p className="mt-1 text-sm text-muted">{emptyCopy(filter)}</p>
        </div>
      ) : (
        <ul className="overflow-hidden rounded-2xl border dugout border-foreground/10 px-4 sm:px-5">
          {visible.map((highlight) => (
            <li key={highlight.id} className="flex gap-3 border-b border-foreground/10 py-3.5 last:border-b-0 sm:gap-4">
              <div className="flex w-11 shrink-0 flex-col items-start gap-1.5">
                <span className="font-display text-xs font-bold text-foreground tabular">{highlight.label}</span>
                <span
                  aria-hidden="true"
                  className={cn(
                    'grid size-7 place-items-center rounded-full text-[10px] font-bold tabular',
                    badgeClass(highlight.kind),
                  )}
                >
                  {highlight.badge}
                </span>
              </div>
              <div className="min-w-0 pt-0.5">
                <p className="text-sm leading-relaxed text-muted text-pretty">
                  <span>{highlight.lead}</span>{' '}
                  <strong className="font-bold text-foreground">{highlight.headline}</strong>
                  {highlight.tail && (
                    <>
                      {' '}
                      <strong className="font-bold text-foreground">{highlight.tail}</strong>
                    </>
                  )}
                </p>
                {highlight.innings === 2 && (
                  <p className="mt-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted/80">
                    2nd innings
                  </p>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
