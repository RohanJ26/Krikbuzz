import { useEffect } from 'react'
import { CheckCircle2, X } from 'lucide-react'
import type { OverEndEvent } from '../types'

type OverToastProps = {
  result: OverEndEvent | null
  onDismiss: () => void
}

export function OverToast({ result, onDismiss }: OverToastProps) {
  useEffect(() => {
    if (!result) return
    const timer = window.setTimeout(onDismiss, 6500)
    return () => window.clearTimeout(timer)
  }, [result, onDismiss])

  if (!result) return null

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-4 left-1/2 z-40 w-[calc(100%-2rem)] max-w-md -translate-x-1/2 animate-rise sm:bottom-6"
    >
      <div className="dugout flex items-center gap-3 rounded-2xl border border-primary/40 px-4 py-3 shadow-xl shadow-black/40">
        <CheckCircle2 className="size-5 shrink-0 text-primary" aria-hidden="true" />
        <div className="min-w-0 flex-1 text-sm">
          <p className="font-semibold text-foreground">
            {result.label} complete ·{' '}
            <span className="tabular text-primary">
              {result.runs} run{result.runs === 1 ? '' : 's'}
            </span>
            {result.resultLabel ? (
              <>
                {' '}
                · <span className="text-accent">{result.resultLabel}</span>
              </>
            ) : null}
          </p>
          <p className="text-xs text-muted">
            {result.scoredCount > 0
              ? `${result.scoredCount} crowd call${result.scoredCount === 1 ? '' : 's'} scored`
              : 'No crowd calls to score for this over'}
            {result.inningsEnded ? ' · innings over' : ''}
          </p>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss over result"
          className="grid size-8 shrink-0 place-items-center rounded-full text-muted transition hover:text-foreground"
        >
          <X className="size-4" aria-hidden="true" />
        </button>
      </div>
    </div>
  )
}
