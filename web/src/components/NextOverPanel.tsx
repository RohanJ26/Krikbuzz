import { useState } from 'react'
import { Check, Lock, Loader2, RotateCw, TrendingUp } from 'lucide-react'
import type { LiveInfo, OverPrediction, PredictionBucket } from '../types'
import { ApiError, api } from '../lib/api'
import { useAuth } from '../lib/auth'
import { usePrediction } from '../lib/useMatchData'
import { cn } from '../lib/cn'
import { Panel } from './Panel'

function PredictionSkeleton() {
  return (
    <div className="animate-pulse space-y-3" aria-hidden="true">
      <div className="h-3.5 w-56 max-w-full rounded bg-surface-2" />
      <div className="grid grid-cols-3 gap-2">
        <div className="h-[64px] rounded-xl bg-surface-2/80" />
        <div className="h-[64px] rounded-xl bg-surface-2/80" />
        <div className="h-[64px] rounded-xl bg-surface-2/80" />
      </div>
      <div className="h-3 w-44 rounded bg-surface-2/70" />
      <span className="sr-only">Loading the next-over prediction…</span>
    </div>
  )
}

export function NextOverPanel({
  matchId,
  live,
  onRequireAuth,
}: {
  matchId: string
  live: LiveInfo
  onRequireAuth: () => void
}) {
  const { user } = useAuth()
  const [version, setVersion] = useState(0)
  const [pending, setPending] = useState<PredictionBucket | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [localPrediction, setLocalPrediction] = useState<OverPrediction | null>(null)

  const upcoming = live.upcomingOver
  const refreshKey = `${matchId}-${live.cycle}-${live.innings}-${upcoming?.over ?? 'none'}-${user?.id ?? 'anon'}-${version}`
  const { data, error: loadError, retry } = usePrediction(matchId, refreshKey)

  const localMatches =
    localPrediction != null &&
    upcoming != null &&
    localPrediction.cycle === live.cycle &&
    localPrediction.innings === upcoming.innings &&
    localPrediction.over === upcoming.over

  const target = data?.upcomingOver ?? null
  const prediction = localMatches ? localPrediction : (data?.prediction ?? null)
  const locked = prediction != null

  const predict = async (bucket: PredictionBucket) => {
    if (!target || locked || pending) return
    if (!user) {
      onRequireAuth()
      return
    }
    setPending(bucket)
    setError(null)
    try {
      const result = await api.predictOver({ innings: target.innings, over: target.over, bucket }, matchId)
      setLocalPrediction(result.prediction)
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 401) {
          setError('Your session expired. Sign in again to lock your prediction.')
          onRequireAuth()
        } else if (err.code === 'ALREADY_PREDICTED') {
          setError('You already predicted this over.')
        } else if (err.code === 'WRONG_OVER' || err.code === 'NO_UPCOMING_OVER') {
          setError('That over just started — the next prediction opens shortly.')
        } else if (err.status === 429) {
          setError('Slow down a touch — try again in a few seconds.')
        } else {
          setError(err.message)
        }
      } else {
        setError('Could not save your prediction. Check your connection and try again.')
      }
    } finally {
      setPending(null)
      setVersion((value) => value + 1)
    }
  }

  const chosenLabel = data?.buckets.find((bucket) => bucket.id === prediction?.bucket)?.label ?? prediction?.bucket

  return (
    <Panel
      id="next-over"
      eyebrow="Before the first ball"
      title="Predict the next over"
      icon={<TrendingUp className="size-4 text-primary" aria-hidden="true" />}
      action={
        <span className="rounded-full border border-primary/40 bg-primary/10 px-2.5 py-1 font-display text-[12px] font-bold uppercase leading-none tracking-[0.12em] text-primary tabular">
          {target ? target.label : 'Next over'}
        </span>
      }
      bodyClassName="px-4 pb-4 pt-2 sm:px-5 sm:pb-5"
    >
      {!data ? (
        loadError ? (
          <div className="flex flex-col items-start gap-2 rounded-xl border border-dashed border-line p-3.5">
            <p className="text-sm text-muted">The next-over prediction could not load right now.</p>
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
          <PredictionSkeleton />
        )
      ) : !target ? (
        <p className="rounded-xl border border-dashed border-line px-3.5 py-3 text-sm text-muted">
          The next over is being set up. Predictions open here as soon as it is scheduled.
        </p>
      ) : (
        <>
          <p className="text-sm leading-relaxed text-foreground">
            How many runs will <span className="font-semibold">{target.label}</span> produce?
            <span className="block text-[11px] text-muted">
              Locks the moment its first ball is bowled · one prediction per fan per over.
            </span>
          </p>

          <div
            role="group"
            aria-label={`Runs in ${target.label}`}
            className="mt-3 grid grid-cols-3 gap-2"
          >
            {data.buckets.map((bucket) => {
              const chosen = prediction?.bucket === bucket.id
              const pendingHere = pending === bucket.id
              return (
                <button
                  key={bucket.id}
                  type="button"
                  aria-pressed={chosen}
                  disabled={Boolean(pending) || locked}
                  onClick={() => predict(bucket.id)}
                  className={cn(
                    'flex flex-col items-center justify-center gap-1 rounded-2xl border px-2 py-3.5 text-center transition sm:px-3',
                    chosen
                      ? 'border-primary bg-primary text-primary-foreground shadow-[0_0_24px_rgba(255,212,71,0.25)]'
                      : 'border-foreground/10 bg-background/50 text-foreground',
                    !locked && !pending && !chosen && 'hover:border-primary/60 hover:bg-surface-2 active:scale-[0.99]',
                    locked && !chosen && 'opacity-45',
                    pendingHere && 'border-primary/60',
                  )}
                >
                  <span className="flex items-center gap-1.5 font-display text-3xl font-bold leading-none tabular">
                    {pendingHere ? (
                      <Loader2 className="size-3.5 shrink-0 animate-spin text-primary" aria-hidden="true" />
                    ) : chosen ? (
                      <Check className="size-4 shrink-0 text-primary-foreground" aria-hidden="true" />
                    ) : null}
                    {bucket.label}
                  </span>
                  <span
                    className={cn(
                      'text-[11px] leading-snug',
                      chosen ? 'font-semibold text-primary-foreground/75' : 'text-muted',
                    )}
                  >
                    {bucket.hint}
                  </span>
                </button>
              )
            })}
          </div>

          {error && (
            <p role="alert" className="mt-3 rounded-lg border border-accent/40 bg-accent/10 px-3 py-2 text-sm text-accent">
              {error}
            </p>
          )}

          <div aria-live="polite">
            {prediction ? (
              <p className="mt-3 flex items-center gap-2 rounded-xl border border-accent/25 bg-accent/10 px-3 py-2 text-xs text-foreground">
                <Lock className="size-3.5 shrink-0 text-accent" aria-hidden="true" />
                <span>
                  Locked in: <span className="font-bold">{chosenLabel}</span> for {target.label} · settles when the
                  over ends (+{data.scoring.correct} exact · +{data.scoring.close} one away).
                </span>
              </p>
            ) : (
              <p className="mt-3 flex items-start gap-1.5 text-[11px] leading-relaxed text-muted/80">
                <TrendingUp className="mt-0.5 size-3 shrink-0 text-primary/80" aria-hidden="true" />
                <span>
                  Correct bucket <span className="font-display text-sm font-bold text-primary">+{data.scoring.correct}</span>{' '}
                  · one bucket away <span className="font-display text-sm font-bold text-accent">+{data.scoring.close}</span>{' '}
                  · points land on the leaderboard when the over ends.
                </span>
              </p>
            )}
          </div>
        </>
      )}
    </Panel>
  )
}
