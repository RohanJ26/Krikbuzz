import { Activity, RotateCw } from 'lucide-react'
import type { LiveInfo } from '../types'
import { useForecast } from '../lib/useMatchData'
import { cn } from '../lib/cn'
import { Panel } from './Panel'

function ForecastSkeleton() {
  return (
    <div className="animate-pulse space-y-4" aria-hidden="true">
      <div className="flex items-end justify-between gap-4">
        <div className="space-y-2">
          <div className="h-2.5 w-24 rounded bg-surface-2" />
          <div className="h-9 w-20 rounded-lg bg-surface-2" />
        </div>
        <div className="space-y-2">
          <div className="h-2.5 w-24 rounded bg-surface-2" />
          <div className="h-9 w-20 rounded-lg bg-surface-2" />
        </div>
      </div>
      <div className="h-2.5 rounded-full bg-surface-2/80" />
      <div className="h-24 rounded-2xl bg-surface-2/60" />
      <span className="sr-only">Simulating the remaining match…</span>
    </div>
  )
}

export function MatchForecast({ matchId, live }: { matchId: string; live: LiveInfo }) {
  const key = `${matchId}-${live.cycle}-${live.innings}-${live.runs}-${live.wickets}-${live.legalBalls}-${live.target ?? 'x'}`
  const { data: forecast, error, loading, retry } = useForecast(matchId, key)

  if (!forecast) {
    return (
      <Panel
        id="forecast"
        eyebrow="Match forecast"
        title="Who's ahead right now"
        icon={<Activity className="size-4 text-primary" aria-hidden="true" />}
      >
        {error ? (
          <div className="flex flex-col items-start gap-2 rounded-xl border border-dashed border-line p-3.5">
            <p className="text-sm text-muted">The forecast could not load right now.</p>
            <button
              type="button"
              onClick={retry}
              className="inline-flex h-8 items-center gap-1.5 rounded-full border border-line px-3 text-xs font-semibold text-foreground transition hover:border-primary/60"
            >
              <RotateCw className="size-3" aria-hidden="true" />
              Try again
            </button>
          </div>
        ) : (
          <ForecastSkeleton />
        )}
      </Panel>
    )
  }

  const a = forecast.winProbability.teamA
  const b = forecast.winProbability.teamB
  const { projected } = forecast
  const scaleMax = Math.max(projected.high, projected.runs, 1)
  const lowPct = Math.max(0, Math.min(100, (projected.low / scaleMax) * 100))
  const highPct = Math.max(0, Math.min(100, (projected.high / scaleMax) * 100))
  const markerPct = Math.max(0, Math.min(100, (projected.runs / scaleMax) * 100))
  const runsNeeded = projected.target != null ? projected.target - live.runs : null
  const favLabel =
    forecast.favourite === 'even'
      ? 'Dead heat'
      : `${forecast.favourite === 'teamA' ? forecast.teamA : forecast.teamB} favoured`

  return (
    <Panel
      id="forecast"
      eyebrow="Match forecast"
      title="Who's ahead right now"
      icon={<Activity className="size-4 text-primary" aria-hidden="true" />}
      action={
        <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-background/50 px-2.5 py-1 text-[11px] font-semibold text-muted">
          <span
            aria-hidden="true"
            className={cn('size-1.5 rounded-full bg-accent', loading && 'animate-pulse')}
          />
          {forecast.samples.toLocaleString()} sims
        </span>
      }
    >
      <div className="flex items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-[11px] font-bold uppercase tracking-[0.14em] text-muted">
            {forecast.teamA}
          </p>
          <p className="mt-0.5 font-display text-4xl font-extrabold leading-none text-primary tabular">
            {a}
            <span className="ml-0.5 align-baseline text-lg font-bold text-primary/70">%</span>
          </p>
        </div>
        <p className="shrink-0 pb-1 text-center font-display text-[11px] font-semibold uppercase tracking-[0.18em] text-muted">
          Win
          <br />
          chance
        </p>
        <div className="min-w-0 text-right">
          <p className="truncate text-[11px] font-bold uppercase tracking-[0.14em] text-muted">
            {forecast.teamB}
          </p>
          <p className="mt-0.5 font-display text-4xl font-extrabold leading-none text-accent tabular">
            {b}
            <span className="ml-0.5 align-baseline text-lg font-bold text-accent/70">%</span>
          </p>
        </div>
      </div>

      <div
        role="img"
        aria-label={`${forecast.teamA} ${a} percent, ${forecast.teamB} ${b} percent to win`}
        className="relative mt-3 flex h-2.5 overflow-hidden rounded-full bg-surface-2"
      >
        <span
          className="h-full rounded-l-full bg-primary transition-[width] duration-700 ease-out"
          style={{ width: `${a}%` }}
        />
        <span className="h-full flex-1 bg-accent transition-all duration-700 ease-out" />
        <span aria-hidden="true" className="absolute left-1/2 top-0 h-full w-px -translate-x-1/2 bg-background/80" />
      </div>
      <p className="mt-1.5 text-[11px] font-semibold text-muted">{favLabel}</p>

      <div className="mt-4 rounded-2xl border border-foreground/10 bg-background/40 p-3.5">
        <div className="flex items-end justify-between gap-3">
          <div>
            <p className="font-display text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">
              Projected {live.innings === 1 ? 'total' : 'finish'}
            </p>
            <p className="mt-1 flex items-baseline gap-1 font-display">
              <span className="text-3xl font-extrabold leading-none text-foreground tabular">
                {projected.runs}
              </span>
              <span className="text-[11px] font-semibold text-muted">runs</span>
            </p>
          </div>
          <div className="text-right">
            <p className="font-display text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">Likely range</p>
            <p className="mt-1 font-display text-sm font-bold text-foreground tabular">
              {projected.low}–{projected.high}
            </p>
          </div>
        </div>

        <div className="relative mt-3 h-2 rounded-full bg-surface-2" aria-hidden="true">
          <div
            className="absolute inset-y-0 rounded-full bg-primary/35 transition-all duration-500"
            style={{ left: `${lowPct}%`, width: `${Math.max(4, highPct - lowPct)}%` }}
          />
          <div
            className="absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-background bg-primary shadow transition-all duration-500"
            style={{ left: `${markerPct}%` }}
          />
        </div>

        {runsNeeded != null && projected.target != null ? (
          <p className="mt-2.5 text-[11px] text-muted tabular">
            {runsNeeded <= 0 ? (
              <span className="font-semibold text-accent">Target chased</span>
            ) : (
              <>
                Need <span className="font-bold text-foreground">{runsNeeded}</span> off{' '}
                <span className="font-bold text-foreground">{projected.ballsLeft}</span> ·{' '}
                {projected.wicketsLeft} wicket{projected.wicketsLeft === 1 ? '' : 's'} in hand
              </>
            )}
          </p>
        ) : (
          <p className="mt-2.5 text-[11px] text-muted tabular">
            <span className="font-bold text-foreground">{projected.ballsLeft}</span> ball
            {projected.ballsLeft === 1 ? '' : 's'} left ·{' '}
            <span className="font-bold text-foreground">{projected.wicketsLeft}</span> wicket
            {projected.wicketsLeft === 1 ? '' : 's'} in hand
          </p>
        )}
      </div>

      <p className="mt-3 text-sm leading-relaxed text-foreground/90">{forecast.headline}</p>
      <p className="mt-2 text-[11px] leading-relaxed text-muted/80">
        Monte Carlo estimate from {forecast.samples.toLocaleString()} simulated finishes of this innings, modelled on{' '}
        {forecast.ballsObserved > 0
          ? `${forecast.ballsObserved.toLocaleString()} stored deliveries`
          : 'the tournament scoring model'}
        .
      </p>
    </Panel>
  )
}
