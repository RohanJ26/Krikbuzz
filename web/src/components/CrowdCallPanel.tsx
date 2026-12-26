import { useState } from 'react'
import { BarChart3, Check, Loader2, Lock, RotateCw, Target, Trophy } from 'lucide-react'
import type { CrowdQuestion, CrowdQuestionKind, LiveInfo } from '../types'
import { ApiError, api } from '../lib/api'
import { useAuth } from '../lib/auth'
import { useCrowd } from '../lib/useMatchData'
import { cn } from '../lib/cn'
import { Panel } from './Panel'

const KIND_LABELS: Record<CrowdQuestionKind, string> = {
  winner: 'Game winner',
  'over-runs': 'Over runs',
  boundary: 'Boundary',
  wicket: 'Wicket',
  six: 'Six',
  extra: 'Extra',
  'dot-balls': 'Dot balls',
}

function pointsTone(points: number | null): string {
  if (points == null || points === 0) return 'text-muted'
  if (points >= 10) return 'text-primary'
  return 'text-accent'
}

function CrowdSkeleton() {
  return (
    <div className="animate-pulse space-y-3" aria-hidden="true">
      <div className="h-3 w-28 rounded bg-surface-2" />
      <div className="h-5 w-56 max-w-full rounded bg-surface-2" />
      <div className="grid grid-cols-3 gap-2">
        <div className="h-[76px] rounded-xl bg-surface-2/80" />
        <div className="h-[76px] rounded-xl bg-surface-2/80" />
        <div className="h-[76px] rounded-xl bg-surface-2/80" />
      </div>
      <div className="h-3 w-40 rounded bg-surface-2/70" />
      <div className="grid grid-cols-3 gap-2">
        <div className="h-10 rounded-xl bg-surface-2/60" />
        <div className="h-10 rounded-xl bg-surface-2/60" />
        <div className="h-10 rounded-xl bg-surface-2/60" />
      </div>
      <span className="sr-only">Loading the crowd call…</span>
    </div>
  )
}

function CrowdQuestionCard({
  question,
  myCall,
  pending,
  onCall,
  variant,
}: {
  question: CrowdQuestion
  myCall: string | null
  pending: string | null
  onCall: (question: CrowdQuestion, optionId: string) => void
  variant: 'spotlight' | 'winner'
}) {
  const compact = variant === 'winner'
  const closed = question.status === 'closed'
  const locked = closed || Boolean(myCall)
  const myOption = question.options.find((option) => option.id === myCall) ?? null
  const correctOption = question.options.find((option) => option.isCorrect) ?? null
  const metaLabel = compact
    ? `Game ${question.cycle} · ${KIND_LABELS[question.kind]}`
    : `Over ${(question.over ?? 0) + 1} · ${KIND_LABELS[question.kind]}`

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <p className="font-display text-[11px] font-semibold uppercase tracking-[0.18em] text-muted">{metaLabel}</p>
        <span className="text-[11px] font-medium text-muted tabular">
          {closed
            ? 'Settled'
            : question.totalCalls > 0
              ? `${question.totalCalls} call${question.totalCalls === 1 ? '' : 's'}`
              : 'No calls yet'}
        </span>
      </div>

      <h3
        className={cn(
          'mt-1 text-balance font-semibold text-foreground',
          compact
            ? 'text-sm leading-snug'
            : 'font-display text-lg font-bold uppercase leading-tight tracking-[0.03em] sm:text-xl',
        )}
      >
        {question.question}
      </h3>

      <div
        role="group"
        aria-label={question.question}
        className={cn('mt-2 grid gap-2', question.options.length === 2 ? 'grid-cols-2' : 'grid-cols-3')}
      >
        {question.options.map((option) => {
          const called = myCall === option.id
          const pendingHere = pending === `${question.id}:${option.id}`
          return (
            <button
              key={option.id}
              type="button"
              aria-pressed={called}
              disabled={Boolean(pending) || locked}
              onClick={() => onCall(question, option.id)}
              className={cn(
                'relative w-full overflow-hidden rounded-2xl border px-2.5 py-2.5 text-left transition sm:px-3',
                called
                  ? 'border-primary bg-primary/15'
                  : option.isCorrect
                    ? 'border-accent/60 bg-accent/10'
                    : 'border-foreground/10 bg-background/50',
                !locked && 'hover:border-primary/60 hover:bg-surface-2 active:scale-[0.99]',
                locked && !called && !option.isCorrect && 'opacity-55',
                pendingHere && 'border-primary/60',
              )}
            >
              <span
                aria-hidden="true"
                className={cn(
                  'absolute inset-y-0 left-0 rounded-r-full transition-[width] duration-700 ease-out',
                  called || option.isCorrect ? 'bg-primary/20' : 'bg-foreground/[0.06]',
                )}
                style={{ width: `${question.totalCalls > 0 ? option.pct : 0}%` }}
              />
              <span className="relative flex flex-col gap-1">
                <span className="flex items-center gap-1.5 text-sm font-semibold leading-tight text-foreground">
                  {pendingHere ? (
                    <Loader2 className="size-3.5 shrink-0 animate-spin text-primary" aria-hidden="true" />
                  ) : called ? (
                    <Check className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
                  ) : option.isCorrect ? (
                    <Check className="size-3.5 shrink-0 text-accent" aria-hidden="true" />
                  ) : null}
                  <span className="min-w-0 break-words">{option.label}</span>
                </span>
                {!compact && option.hint && (
                  <span className="text-[11px] leading-snug text-muted">{option.hint}</span>
                )}
                <span className="flex items-baseline gap-1.5 tabular">
                  <span
                    className={cn(
                      'font-display text-lg font-bold leading-none',
                      called ? 'text-primary' : option.isCorrect ? 'text-accent' : 'text-foreground',
                    )}
                  >
                    {question.totalCalls > 0 ? `${option.pct}%` : '—'}
                  </span>
                  <span className="text-[11px] text-muted">
                    {option.votes} call{option.votes === 1 ? '' : 's'}
                  </span>
                </span>
              </span>
            </button>
          )
        })}
      </div>

      {closed ? (
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-xl border border-foreground/10 bg-background/40 px-3 py-2">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
            <Check className="size-3.5 shrink-0 text-accent" aria-hidden="true" />
            <span>{question.resultLabel ?? 'Settled'}</span>
            {correctOption && (
              <span className="font-normal text-muted"> · {correctOption.pct}% of the crowd got it</span>
            )}
          </p>
          {myCall ? (
            <span className="text-xs text-muted">
              You called <span className="font-semibold text-foreground">{myOption?.label ?? myCall}</span>
              <span className={cn('ml-1.5 font-display font-bold tabular', pointsTone(question.myPoints))}>
                {question.myPoints && question.myPoints > 0 ? `+${question.myPoints} pts` : '0 pts'}
              </span>
            </span>
          ) : (
            <span className="text-xs text-muted">You sat this one out</span>
          )}
        </div>
      ) : myCall ? (
        <p className="mt-2.5 flex items-center gap-2 rounded-xl border border-accent/25 bg-accent/10 px-3 py-2 text-xs text-foreground">
          <Lock className="size-3.5 shrink-0 text-accent" aria-hidden="true" />
          <span>
            Locked in: <span className="font-bold">{myOption?.label ?? myCall}</span> ·{' '}
            {compact
              ? `settles when Game ${question.cycle} ends`
              : `settles when Over ${(question.over ?? 0) + 1} ends`}
          </span>
        </p>
      ) : (
        <p className="mt-2.5 text-[11px] leading-relaxed text-muted/80">
          {compact
            ? 'Open all game. One call per fan.'
            : 'One call per fan — it locks the moment the over ends.'}
        </p>
      )}
    </div>
  )
}

export function CrowdCallPanel({
  matchId,
  live,
  crowdTick,
  onRequireAuth,
}: {
  matchId: string
  live: LiveInfo
  crowdTick: number
  onRequireAuth: () => void
}) {
  const { user } = useAuth()
  const [version, setVersion] = useState(0)
  const [pending, setPending] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [localCalls, setLocalCalls] = useState<Record<number, string>>({})

  const refreshKey = `${matchId}-${live.cycle}-${live.innings}-${live.over}-${user?.id ?? 'anon'}-${crowdTick}-${version}`
  const { data, error: loadError, retry } = useCrowd(matchId, refreshKey)

  const call = async (question: CrowdQuestion, optionId: string) => {
    if (question.status !== 'open') return
    if (!user) {
      onRequireAuth()
      return
    }
    if (question.myCall || localCalls[question.id] || pending) return
    setPending(`${question.id}:${optionId}`)
    setError(null)
    try {
      await api.callCrowd(question.id, optionId, matchId)
      setLocalCalls((previous) => ({ ...previous, [question.id]: optionId }))
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 401) {
          setError('Your session expired. Sign in again to lock your call.')
          onRequireAuth()
        } else if (err.code === 'QUESTION_CLOSED') {
          setError('That question just settled — the next one is on its way.')
        } else if (err.code === 'ALREADY_CALLED') {
          setError('You already made this call.')
        } else if (err.status === 429) {
          setError('Slow down a touch — try again in a few seconds.')
        } else {
          setError(err.message)
        }
      } else {
        setError('Could not lock your call. Check your connection and try again.')
      }
    } finally {
      setPending(null)
      setVersion((value) => value + 1)
    }
  }

  const totalCalls = data ? data.spotlight.totalCalls + (data.winner?.totalCalls ?? 0) : 0

  return (
    <Panel
      id="crowd-call"
      eyebrow="Fan pulse"
      title="Call it with the crowd"
      icon={<BarChart3 className="size-4 text-primary" aria-hidden="true" />}
      action={
        <span className="rounded-full border border-primary/40 bg-primary/10 px-2.5 py-1 font-display text-[12px] font-bold uppercase leading-none tracking-[0.12em] text-primary tabular">
          {data ? `${totalCalls} call${totalCalls === 1 ? '' : 's'}` : 'Crowd call'}
        </span>
      }
      bodyClassName="px-4 pb-4 pt-2 sm:px-5 sm:pb-5"
    >
      {!data ? (
        loadError ? (
          <div className="flex flex-col items-start gap-2 rounded-xl border border-dashed border-line p-3.5">
            <p className="text-sm text-muted">The crowd call could not load right now.</p>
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
          <CrowdSkeleton />
        )
      ) : (
        <>
          <CrowdQuestionCard
            question={data.spotlight}
            myCall={data.spotlight.myCall ?? localCalls[data.spotlight.id] ?? null}
            pending={pending}
            onCall={call}
            variant="spotlight"
          />

          {data.winner && (
            <div className="mt-3 border-t border-foreground/10 pt-3">
              <CrowdQuestionCard
                question={data.winner}
                myCall={data.winner.myCall ?? localCalls[data.winner.id] ?? null}
                pending={pending}
                onCall={call}
                variant="winner"
              />
            </div>
          )}

          {error && (
            <p role="alert" className="mt-3 rounded-lg border border-accent/40 bg-accent/10 px-3 py-2 text-sm text-accent">
              {error}
            </p>
          )}

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-foreground/10 bg-background/40 px-3 py-2.5">
            {data.me ? (
              <>
                <span className="flex items-center gap-1.5 text-xs text-muted">
                  <Trophy className="size-3.5 text-primary" aria-hidden="true" />
                  You:{' '}
                  <span className="font-display font-bold text-foreground tabular">{data.me.points} pts</span>
                  <span className="tabular">· #{data.me.rank}</span>
                </span>
                <span className="text-[11px] text-muted tabular">
                  {data.me.exactHits} correct · {data.me.closeHits} close · {data.me.callsScored} scored
                </span>
              </>
            ) : user ? (
              <span className="text-xs text-muted">
                Make a call to reach the leaderboard — a correct answer earns{' '}
                <span className="font-semibold text-foreground">{data.scoring.correct} points</span>.
              </span>
            ) : (
              <span className="text-xs text-muted">
                Calls are free — sign in to keep your points on the leaderboard.
              </span>
            )}
          </div>

          {data.recent.length > 0 && (
            <div className="mt-3 border-t border-foreground/10 pt-3">
              <p className="font-display text-[11px] font-semibold uppercase tracking-[0.2em] text-muted">Earlier calls</p>
              <ul className="mt-1.5 flex flex-col gap-1.5">
                {data.recent.slice(0, 2).map((question) => (
                  <li key={question.id} className="flex items-start justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <p className="truncate font-medium text-foreground/90">{question.question}</p>
                      <p className="text-[11px] text-muted">
                        {question.resultLabel ?? 'Settled'}
                        {question.myCall
                          ? ` · you called ${question.options.find((option) => option.id === question.myCall)?.label ?? question.myCall}`
                          : ' · no call'}
                      </p>
                    </div>
                    {question.myCall && (
                      <span className={cn('shrink-0 font-display text-xs font-bold tabular', pointsTone(question.myPoints))}>
                        {question.myPoints && question.myPoints > 0 ? `+${question.myPoints}` : '0'}{' '}
                        <span className="text-[10px] font-semibold uppercase tracking-wider text-muted">pts</span>
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <p className="mt-3 flex items-start gap-1.5 text-[11px] leading-relaxed text-muted/80">
            <Target className="mt-0.5 size-3 shrink-0 text-primary/80" aria-hidden="true" />
            <span>
              A different question every over · correct call{' '}
              <span className="font-display text-sm font-bold text-primary">+{data.scoring.correct}</span> · one step off{' '}
              <span className="font-display text-sm font-bold text-accent">+{data.scoring.close}</span> · calls lock when
              the over ends.
            </span>
          </p>
        </>
      )}
    </Panel>
  )
}
