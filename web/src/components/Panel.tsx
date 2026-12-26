import type { ReactNode } from 'react'
import { cn } from '../lib/cn'

type PanelProps = {
  id?: string
  eyebrow?: string
  title?: string
  icon?: ReactNode
  action?: ReactNode
  children: ReactNode
  className?: string
  bodyClassName?: string
}

export function Panel({ id, eyebrow, title, icon, action, children, className, bodyClassName }: PanelProps) {
  const hasHeader = Boolean(eyebrow || title || action)
  return (
    <section
      id={id}
      className={cn(
        'dugout relative overflow-hidden rounded-2xl border border-foreground/10 shadow-[inset_0_1px_0_rgba(245,241,227,0.06)]',
        className,
      )}
    >
      {hasHeader && (
        <header className="flex items-start justify-between gap-3 px-4 pt-4 sm:px-5 sm:pt-5">
          <div className="min-w-0">
            {eyebrow && (
              <p className="font-display text-[11px] font-semibold uppercase leading-none tracking-[0.2em] text-primary">
                {eyebrow}
              </p>
            )}
            {title && (
              <h2 className="mt-1 flex items-center gap-2 font-display text-xl font-bold uppercase leading-[1.05] tracking-[0.03em] text-foreground sm:text-2xl">
                {icon}
                <span className="text-balance">{title}</span>
              </h2>
            )}
          </div>
          {action && <div className="shrink-0">{action}</div>}
        </header>
      )}
      <div className={cn('px-4 pb-4 pt-3 sm:px-5 sm:pb-5', bodyClassName)}>{children}</div>
    </section>
  )
}
