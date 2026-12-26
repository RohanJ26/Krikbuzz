import { useRef } from 'react'
import { Loader2, RefreshCw, Sparkles } from 'lucide-react'
import type { Ball } from '../types'
import { ballChipClass, ballChipText, ballHeadline, formatTime } from '../lib/format'
import { cn } from '../lib/cn'
import { Panel } from './Panel'

type BallFeedProps = {
  balls: Ball[]
  loaded: boolean
  loadError: string | null
  onRetry: () => void
  eyebrow?: string
  title?: string
}

function FeedSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-hidden="true">
      {[0, 1, 2].map((index) => (
        <div key={index} className="flex items-start gap-3 animate-pulse">
          <div className="size-9 shrink-0 rounded-full bg-surface-2" />
          <div className="flex-1 space-y-2">
            <div className="h-3.5 w-2/3 rounded bg-surface-2" />
            <div className="h-3 w-full rounded bg-surface-2/70" />
            <div className="h-2.5 w-1/3 rounded bg-surface-2/60" />
          </div>
        </div>
      ))}
    </div>
  )
}

export function BallFeed({
  balls,
  loaded,
  loadError,
  onRetry,
  eyebrow = 'Ball by ball',
  title = 'Live commentary',
}: BallFeedProps) {
  const initialMaxSeq = useRef<number | null>(null)
  if (initialMaxSeq.current === null && balls.length > 0) {
    initialMaxSeq.current = balls[balls.length - 1].seq
  }
  const latestSeq = balls.length > 0 ? balls[balls.length - 1].seq : null
  const newestFirst = [...balls].reverse()

  const rows: Array<
    | { kind: 'ball'; ball: Ball; startsGroup: boolean }
    | { kind: 'divider'; key: string; label: string }
  > = []
  let previousGroupKey: string | null = null
  for (const ball of newestFirst) {
    const groupKey = `${ball.cycle}-${ball.innings}`
    if (groupKey !== previousGroupKey) {
      rows.push({
        kind: 'divider',
        key: `divider-${groupKey}-${ball.seq}`,
        label: `Innings ${ball.innings} · Game ${ball.cycle}`,
      })
      previousGroupKey = groupKey
    }
    rows.push({ kind: 'ball', ball, startsGroup: false })
  }

  return (
    <Panel
      id="feed"
      eyebrow={eyebrow}
      title={title}
      icon={<Sparkles className="size-4 text-primary" aria-hidden="true" />}
      action={
        <span className="rounded-full border border-line bg-background/50 px-2.5 py-1 text-[11px] font-semibold text-muted tabular">
          {loaded ? `${balls.length} shown` : 'loading'}
        </span>
      }
      bodyClassName="px-4 pb-4 pt-2 sm:px-5 sm:pb-5"
    >
      {!loaded && balls.length === 0 && !loadError && <FeedSkeleton />}

      {!loaded && balls.length === 0 && loadError && (
        <div className="rounded-xl border border-primary/40 bg-primary/10 px-4 py-5 text-center">
          <p className="text-sm font-semibold text-foreground">Could not load the live feed</p>
          <p className="mt-1 text-sm text-muted">{loadError}</p>
          <button
            type="button"
            onClick={onRetry}
            className="mt-3 inline-flex h-9 items-center gap-1.5 rounded-full bg-primary px-3.5 text-sm font-bold text-primary-foreground transition hover:brightness-110"
          >
            <RefreshCw className="size-3.5" aria-hidden="true" />
            Retry
          </button>
        </div>
      )}

      {loaded && balls.length === 0 && (
        <div className="rounded-xl border border-dashed border-line px-4 py-8 text-center">
          <p className="font-display text-sm font-semibold text-foreground">Waiting for the first ball</p>
          <p className="mt-1 text-sm text-muted">The next delivery lands in a couple of seconds.</p>
        </div>
      )}

      {balls.length > 0 && (
        <div
          className="scroll-slim -mr-1 max-h-[26rem] overflow-y-auto pr-1 lg:max-h-[34rem]"
          role="log"
          aria-label="Ball-by-ball commentary"
        >
          <ul className="flex flex-col">
            {rows.map((row) =>
              row.kind === 'divider' ? (
                <li
                  key={row.key}
                  className="my-3 flex items-center gap-2 font-display text-[11px] font-semibold uppercase tracking-[0.18em] text-muted/80 first:mt-0"
                >
                  <span className="h-px flex-1 bg-line/70" aria-hidden="true" />
                  <span>{row.label}</span>
                  <span className="h-px flex-1 bg-line/70" aria-hidden="true" />
                </li>
              ) : (
                <li
                  key={row.ball.seq}
                  className={cn(
                    'flex items-start gap-3 border-b border-foreground/10 py-3 last:border-b-0',
                    initialMaxSeq.current != null &&
                      row.ball.seq > initialMaxSeq.current &&
                      'animate-ball-in',
                  )}
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      'mt-0.5 inline-flex size-9 shrink-0 items-center justify-center rounded-full font-display text-sm font-bold tabular',
                      ballChipClass(row.ball),
                    )}
                  >
                    {ballChipText(row.ball)}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-sm font-semibold leading-snug text-foreground">
                        {ballHeadline(row.ball)}
                      </p>
                      <span className="shrink-0 rounded-md bg-background/60 px-1.5 py-0.5 font-display text-[11px] font-semibold text-muted tabular">
                        {row.ball.label}
                      </span>
                    </div>
                    {row.ball.commentary ? (
                      <p className="mt-1 flex items-start gap-1.5 text-sm leading-relaxed text-muted">
                        <Sparkles
                          className="mt-1 size-3.5 shrink-0 text-primary/80"
                          aria-hidden="true"
                        />
                        <span className="text-pretty">{row.ball.commentary}</span>
                      </p>
                    ) : row.ball.seq === latestSeq ? (
                      <p className="mt-1 flex items-center gap-1.5 text-xs text-muted/80">
                        <Loader2 className="size-3 animate-spin" aria-hidden="true" />
                        Writing AI commentary…
                      </p>
                    ) : null}
                    <p className="mt-1.5 text-[11px] text-muted/70 tabular">
                      {row.ball.score.runs}/{row.ball.score.wickets} after {row.ball.score.overs} ov ·{' '}
                      {formatTime(row.ball.createdAt)}
                    </p>
                  </div>
                </li>
              ),
            )}
          </ul>
        </div>
      )}
    </Panel>
  )
}
