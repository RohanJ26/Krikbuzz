import { useMemo } from 'react'
import type { Ball, LiveInfo, MatchInfo } from '../types'
import { groupOversForGame } from '../lib/highlights'
import { ballAriaLabel, ballChipClass, ballChipText } from '../lib/format'
import { cn } from '../lib/cn'

export function OversPanel({
  balls,
  match,
  live,
}: {
  balls: Ball[]
  match: MatchInfo
  live: LiveInfo
}) {
  const groups = useMemo(() => groupOversForGame(balls, live.cycle), [balls, live.cycle])
  const inningsOrder = useMemo(() => {
    const seen: number[] = []
    for (const group of groups) if (!seen.includes(group.innings)) seen.push(group.innings)
    return seen
  }, [groups])

  return (
    <div className="flex flex-col gap-3">
      <header>
        <p className="font-display text-[11px] font-semibold uppercase tracking-[0.2em] text-primary">Overs</p>
        <h2 className="mt-1 font-display text-xl font-bold uppercase leading-tight tracking-[0.03em] text-foreground sm:text-2xl">
          Over-by-over · Game {live.cycle}
        </h2>
        <p className="mt-0.5 text-xs text-muted">Every delivery of the current game, newest over first.</p>
      </header>

      {groups.length === 0 && (
        <div className="rounded-2xl border border-dashed border-line px-4 py-8 text-center">
          <p className="font-display text-sm font-semibold text-foreground">No overs bowled yet</p>
          <p className="mt-1 text-sm text-muted">The first over will build here ball by ball.</p>
        </div>
      )}

      {inningsOrder.map((innings) => {
        const battingTeam = innings === 1 ? match.teamA : match.teamB
        const inningsGroups = groups.filter((group) => group.innings === innings)
        return (
          <section key={innings} aria-label={`${innings === 1 ? '1st' : '2nd'} innings overs`} className="flex flex-col gap-2">
            <h3 className="flex items-center gap-2 px-1 text-[11px] font-bold uppercase tracking-[0.16em] text-muted">
              <span className="h-px flex-1 bg-line/60" aria-hidden="true" />
              {innings === 1 ? '1st innings' : '2nd innings'} · {battingTeam}
              <span className="h-px flex-1 bg-line/60" aria-hidden="true" />
            </h3>
            {inningsGroups.map((group) => {
              const inProgress =
                live.innings === group.innings && live.over === group.over && !group.complete
              return (
                <article key={group.key} className="rounded-2xl border dugout border-foreground/10 px-4 py-3 sm:px-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <h4 className="font-display text-sm font-semibold text-foreground">Over {group.over + 1}</h4>
                      {inProgress && (
                        <span className="inline-flex items-center gap-1 rounded-full border border-accent/30 bg-accent/10 px-2 py-0.5 font-display text-[10px] font-bold uppercase tracking-[0.14em] text-accent">
                          <span aria-hidden="true" className="size-1.5 animate-pulse rounded-full bg-accent" />
                          In progress
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-muted tabular">
                      <span className="font-display text-sm font-bold text-foreground">{group.runs}</span>{' '}
                      run{group.runs === 1 ? '' : 's'}
                      {group.wickets > 0 && (
                        <>
                          <span aria-hidden="true" className="mx-1.5 text-line">
                            ·
                          </span>
                          <span className="font-semibold text-primary">
                            {group.wickets} wicket{group.wickets === 1 ? '' : 's'}
                          </span>
                        </>
                      )}
                    </p>
                  </div>
                  <ol className="mt-3 flex flex-wrap items-center gap-1.5" aria-label={`Deliveries in over ${group.over + 1}`}>
                    {group.balls.map((ball) => (
                      <li
                        key={ball.seq}
                        aria-label={ballAriaLabel(ball)}
                        title={`${ball.label} · ${ball.batter} vs ${ball.bowler}`}
                        className={cn(
                          'inline-flex h-8 min-w-8 items-center justify-center rounded-full px-2 font-display text-xs font-bold tabular',
                          ballChipClass(ball),
                        )}
                      >
                        <span aria-hidden="true">{ballChipText(ball)}</span>
                      </li>
                    ))}
                  </ol>
                </article>
              )
            })}
          </section>
        )
      })}
    </div>
  )
}
