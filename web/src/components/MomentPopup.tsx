import type { MatchMoment } from '../lib/useMatchMoment'
import { cn } from '../lib/cn'

type MomentCopy = {
  word: string
  size: string
  tone: string
  bar: string
}

const COPY: Record<MatchMoment['kind'], MomentCopy> = {
  six: {
    word: 'Six!',
    size: 'text-7xl sm:text-8xl',
    tone: 'text-primary [text-shadow:0_0_38px_rgba(255,212,71,0.5),0_10px_28px_rgba(0,0,0,0.7)]',
    bar: 'bg-primary',
  },
  four: {
    word: 'Four!',
    size: 'text-7xl sm:text-8xl',
    tone: 'text-foreground [text-shadow:0_0_34px_rgba(245,241,227,0.45),0_10px_28px_rgba(0,0,0,0.7)]',
    bar: 'bg-foreground',
  },
  wicket: {
    word: 'Wicket!',
    size: 'text-6xl sm:text-7xl',
    tone: 'text-accent [text-shadow:0_0_36px_rgba(255,90,60,0.55),0_10px_28px_rgba(0,0,0,0.7)]',
    bar: 'bg-accent',
  },
}

function detailLine(moment: MatchMoment): string {
  if (moment.kind === 'wicket') return `${moment.batter} ${moment.wicketType ?? 'out'} · ${moment.bowler}`
  return `${moment.batter} off ${moment.bowler}`
}

function announcement(moment: MatchMoment): string {
  if (moment.kind === 'wicket') return `Wicket! ${moment.batter} ${moment.wicketType ?? 'out'}`
  return `${moment.kind === 'six' ? 'Six' : 'Four'}! ${moment.batter} off ${moment.bowler}`
}

export function MomentPopup({ moment, className }: { moment: MatchMoment | null; className?: string }) {
  const copy = moment ? COPY[moment.kind] : null
  return (
    <>
      <p role="status" aria-live="polite" className="sr-only">
        {moment ? announcement(moment) : ''}
      </p>
      {moment && copy && (
        <div
          key={moment.id}
          aria-hidden="true"
          className={cn(
            'pointer-events-none absolute inset-x-0 top-0 z-20 flex h-[280px] items-center justify-center px-4',
            className,
          )}
        >
          <div className="absolute inset-0 bg-[radial-gradient(62%_58%_at_50%_46%,rgba(4,19,15,0.9)_0%,rgba(4,19,15,0.48)_58%,transparent_84%)]" />
          <div className="moment-pop relative flex flex-col items-center text-center">
            <p
              className={cn(
                'font-display font-extrabold uppercase leading-[0.82] tracking-[-0.01em]',
                copy.size,
                copy.tone,
              )}
            >
              {copy.word}
            </p>
            <span aria-hidden="true" className={cn('moment-sweep mt-2 h-[3px] w-36 rounded-full sm:w-48', copy.bar)} />
            <p className="mt-2.5 font-display text-sm font-semibold uppercase tracking-[0.16em] text-foreground/90 sm:text-base">
              {detailLine(moment)}
            </p>
          </div>
        </div>
      )}
    </>
  )
}
