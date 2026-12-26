import { Trophy } from 'lucide-react'
import type { LeaderboardEntry } from '../types'
import { useAuth } from '../lib/auth'
import { cn } from '../lib/cn'
import { Panel } from './Panel'

type LeaderboardProps = {
  entries: LeaderboardEntry[]
}

export function Leaderboard({ entries }: LeaderboardProps) {
  const { user } = useAuth()
  const top = entries.slice(0, 10)

  return (
    <Panel
      id="leaderboard"
      eyebrow="Crowd call table"
      title="Leaderboard"
      icon={<Trophy className="size-4 text-primary" aria-hidden="true" />}
      action={
        top.length > 0 ? (
          <span className="rounded-full border border-line bg-background/50 px-2.5 py-1 text-[11px] font-semibold text-muted">
            Top {top.length}
          </span>
        ) : undefined
      }
      bodyClassName="px-4 pb-4 pt-2 sm:px-5 sm:pb-5"
    >
      {top.length === 0 ? (
        <div className="rounded-xl border border-dashed border-line px-4 py-6 text-center">
          <p className="font-display text-sm font-semibold text-foreground">Nobody on the board yet</p>
          <p className="mt-1 text-sm leading-relaxed text-muted">
            Call it with the crowd. Correct answers earn 10 points, one step off earns 3.
          </p>
        </div>
      ) : (
        <ol className="flex flex-col">
          {top.map((entry) => {
            const isMe = Boolean(user && entry.userId === user.id)
            return (
              <li
                key={entry.userId}
                className={cn(
                  'flex items-center gap-3 rounded-xl px-2 py-2.5',
                  isMe && 'bg-primary/10 ring-1 ring-inset ring-primary/30',
                )}
              >
                <span
                  className={cn(
                    'grid size-7 shrink-0 place-items-center rounded-lg font-display text-xs font-bold tabular',
                    entry.rank === 1
                      ? 'bg-primary text-primary-foreground'
                      : entry.rank <= 3
                        ? 'bg-primary/15 text-primary'
                        : 'bg-background/60 text-muted',
                  )}
                >
                  {entry.rank}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-foreground">
                    {entry.name}
                    {isMe && (
                      <span className="ml-1.5 rounded bg-primary/20 px-1 py-0.5 text-[9px] font-bold uppercase tracking-wider text-primary">
                        You
                      </span>
                    )}
                  </p>
                  <p className="text-[11px] text-muted tabular">
                    {entry.exactHits} correct · {entry.closeHits} close · {entry.callsScored} scored
                  </p>
                </div>
                <span className="font-display text-lg font-bold tabular text-foreground">
                  {entry.points}
                  <span className="ml-1 text-[10px] font-semibold uppercase tracking-wider text-muted">pts</span>
                </span>
              </li>
            )
          })}
        </ol>
      )}
    </Panel>
  )
}
