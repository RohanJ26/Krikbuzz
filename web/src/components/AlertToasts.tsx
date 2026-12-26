import { useEffect } from 'react'
import { MessageSquareText, X } from 'lucide-react'
import type { AlertToast } from '../lib/useMatchAlerts'

function ToastCard({ toast, onDismiss }: { toast: AlertToast; onDismiss: (key: number) => void }) {
  useEffect(() => {
    const timer = window.setTimeout(() => onDismiss(toast.key), 9000)
    return () => window.clearTimeout(timer)
  }, [toast.key, onDismiss])

  return (
    <li className="dugout animate-rise flex items-start gap-2.5 rounded-2xl border border-primary/40 px-3.5 py-3 shadow-2xl">
      <span
        aria-hidden="true"
        className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-full bg-primary/15 text-primary"
      >
        <MessageSquareText className="size-4" />
      </span>
      <a
        href={`#/room/${toast.code}`}
        onClick={() => onDismiss(toast.key)}
        className="min-w-0 flex-1 text-left"
      >
        <p className="flex flex-wrap items-baseline gap-x-1.5 text-xs text-muted">
          <span className="font-semibold text-foreground">{toast.message.userName}</span>
          <span>in {toast.roomName}</span>
        </p>
        <p className="mt-0.5 line-clamp-2 text-sm leading-relaxed text-foreground">{toast.message.text}</p>
        <p className="mt-1 text-[11px] font-semibold text-primary">Open room chat</p>
      </a>
      <button
        type="button"
        onClick={() => onDismiss(toast.key)}
        aria-label="Dismiss room message alert"
        className="grid size-7 shrink-0 place-items-center rounded-full text-muted transition hover:bg-surface-2 hover:text-foreground"
      >
        <X className="size-3.5" aria-hidden="true" />
      </button>
    </li>
  )
}

export function AlertToasts({
  toasts,
  onDismiss,
}: {
  toasts: AlertToast[]
  onDismiss: (key: number) => void
}) {
  if (toasts.length === 0) return null
  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 bottom-4 z-40 flex justify-center px-3 sm:justify-end sm:px-6"
      style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
    >
      <ul className="pointer-events-auto flex w-full max-w-sm flex-col gap-2">
        {toasts.map((toast) => (
          <ToastCard key={toast.key} toast={toast} onDismiss={onDismiss} />
        ))}
      </ul>
    </div>
  )
}
