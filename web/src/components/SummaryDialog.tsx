import { useEffect, useRef } from 'react'
import { Sparkles, X } from 'lucide-react'
import type { InningsSummaryPayload, MatchInfo } from '../types'

type SummaryDialogProps = {
  summary: InningsSummaryPayload
  match: MatchInfo | null
  onClose: () => void
}

export function SummaryDialog({ summary, match, onClose }: SummaryDialogProps) {
  const closeRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    closeRef.current?.focus()
  }, [])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  const battingTeam = summary.innings === 1 ? match?.teamA : match?.teamB

  return (
    <div
      className="fixed inset-0 z-50 grid place-items-center bg-background/80 p-4 backdrop-blur-sm"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="summary-title"
        className="dugout w-full max-w-md animate-rise rounded-2xl border border-primary/30 p-5 shadow-2xl shadow-black/50 sm:p-6"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="flex items-center gap-1.5 font-display text-[11px] font-semibold uppercase tracking-[0.2em] text-primary">
              <Sparkles className="size-3" aria-hidden="true" />
              Innings summary · AI
            </p>
            <h2
              id="summary-title"
              className="mt-1 font-display text-2xl font-bold uppercase leading-tight tracking-[0.03em] text-foreground"
            >
              Innings {summary.innings}
              {battingTeam ? ` — ${battingTeam}` : ''}
            </h2>
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Close innings summary"
            className="grid size-8 shrink-0 place-items-center rounded-full border border-line text-muted transition hover:text-foreground"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>

        <p className="mt-4 text-sm leading-relaxed text-foreground text-pretty">{summary.summary}</p>

        {summary.highlights.length > 0 && (
          <div className="mt-4">
            <p className="font-display text-[11px] font-semibold uppercase tracking-[0.2em] text-muted">Three highlights</p>
            <ol className="mt-2 flex flex-col gap-2">
              {summary.highlights.slice(0, 3).map((highlight, index) => (
                <li key={index} className="flex gap-2.5 text-sm leading-relaxed text-foreground/90">
                  <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-md bg-primary/15 font-display text-[11px] font-bold text-primary">
                    {index + 1}
                  </span>
                  <span className="text-pretty">{highlight}</span>
                </li>
              ))}
            </ol>
          </div>
        )}

        <div className="mt-5 flex items-center justify-between gap-3">
          <span className="rounded-full border border-accent/30 bg-accent/10 px-2.5 py-1 text-[11px] font-semibold text-accent">
            {summary.engine === 'ai' ? 'AI · grounded in ball log' : 'Data engine · grounded in ball log'}
          </span>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-10 items-center rounded-xl bg-primary px-4 text-sm font-bold text-primary-foreground transition hover:brightness-110"
          >
            Back to the match
          </button>
        </div>
      </div>
    </div>
  )
}
