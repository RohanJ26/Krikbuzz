import { Sparkles } from 'lucide-react'
import type { ArchiveInningsDetail } from '../types'
import { cn } from '../lib/cn'

function OverBars({ innings }: { innings: ArchiveInningsDetail }) {
  const maxRuns = innings.overByOver.reduce((max, over) => Math.max(max, over.runs), 0)
  return (
    <ol
      className="mt-4 flex min-w-full items-end gap-2 overflow-x-auto pb-1"
      aria-label={`Runs per over for ${innings.battingTeam}`}
    >
      {innings.overByOver.map((over) => {
        const height = maxRuns > 0 ? Math.max(10, Math.round((over.runs / maxRuns) * 100)) : 10
        const label = `Over ${over.over + 1}: ${over.runs} run${over.runs === 1 ? '' : 's'}${
          over.wickets > 0 ? `, ${over.wickets} wicket${over.wickets === 1 ? '' : 's'}` : ''
        }`
        return (
          <li
            key={over.over}
            aria-label={label}
            title={label}
            className="flex min-w-9 flex-1 flex-col items-center gap-1.5"
          >
            <span aria-hidden="true" className="font-display text-xs font-bold text-foreground tabular">
              {over.runs}
            </span>
            <div aria-hidden="true" className="flex h-24 w-full max-w-9 items-end justify-center">
              <div
                className={cn('w-full rounded-md', over.wickets > 0 ? 'bg-primary' : 'bg-accent/75')}
                style={{ height: `${height}%` }}
              />
            </div>
            <span aria-hidden="true" className="text-[10px] text-muted tabular">
              Ov {over.over + 1}
            </span>
            {over.wickets > 0 && (
              <span aria-hidden="true" className="text-[9px] font-bold uppercase text-primary">
                {over.wickets}W
              </span>
            )}
          </li>
        )
      })}
    </ol>
  )
}

export function InningsBreakdown({ innings }: { innings: ArchiveInningsDetail }) {
  const scorecard = innings.scorecard
  const inningsName = innings.innings === 1 ? '1st innings' : '2nd innings'

  return (
    <div className="flex flex-col gap-3">
      <div className="rounded-2xl border border-foreground/10 bg-background/40 p-4">
        <p className="flex items-center gap-1.5 font-display text-[11px] font-semibold uppercase tracking-[0.2em] text-primary">
          <Sparkles className="size-3" aria-hidden="true" /> AI innings summary
        </p>
        <p className="mt-2 text-sm leading-relaxed text-foreground/90 text-pretty">
          {innings.summary ??
            `${innings.battingTeam} posted ${innings.runs}/${innings.wickets} in ${innings.overs} overs.`}
        </p>
        {innings.highlights.length > 0 && (
          <ol className="mt-3 flex flex-col gap-2">
            {innings.highlights.slice(0, 3).map((highlight, index) => (
              <li key={index} className="flex gap-2.5 text-sm leading-relaxed text-foreground/85">
                <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-md bg-primary/15 font-display text-[11px] font-bold text-primary">
                  {index + 1}
                </span>
                <span className="text-pretty">{highlight}</span>
              </li>
            ))}
          </ol>
        )}
      </div>

      {scorecard && (
        <>
          <section
            aria-labelledby={`batting-title-${innings.innings}`}
            className="rounded-2xl border dugout border-foreground/10 p-4 sm:p-5"
          >
            <p className="font-display text-[11px] font-semibold uppercase tracking-[0.2em] text-muted">
              Batting · {inningsName}
            </p>
            <h3
              id={`batting-title-${innings.innings}`}
              className="mt-0.5 font-display text-base font-semibold tracking-tight text-foreground"
            >
              {innings.battingTeam} — {innings.runs}/{innings.wickets} in {innings.overs} overs
            </h3>
            <div className="scroll-slim mt-3 overflow-x-auto">
              <table className="w-full min-w-[25rem] border-collapse text-left text-sm">
                <caption className="sr-only">
                  Batting scorecard for {innings.battingTeam}, {inningsName}
                </caption>
                <thead>
                  <tr className="text-[10px] uppercase tracking-[0.14em] text-muted">
                    <th scope="col" className="w-full pb-2 pr-3 font-bold">
                      Batter
                    </th>
                    <th scope="col" className="pb-2 pl-2 text-right font-bold">
                      R
                    </th>
                    <th scope="col" className="pb-2 pl-2 text-right font-bold">
                      B
                    </th>
                    <th scope="col" className="pb-2 pl-2 text-right font-bold">
                      4s
                    </th>
                    <th scope="col" className="pb-2 pl-2 text-right font-bold">
                      6s
                    </th>
                    <th scope="col" className="pb-2 pl-2 text-right font-bold">
                      SR
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {scorecard.batting.map((line) => (
                    <tr key={line.name} className="border-t border-foreground/10">
                      <th scope="row" className="py-2 pr-3 font-medium text-foreground">
                        <span className="block">{line.name}</span>
                        <span className="block text-[11px] font-normal text-muted">
                          {line.out ? (line.dismissal ? `out (${line.dismissal})` : 'out') : 'not out'}
                        </span>
                      </th>
                      <td className="py-2 pl-2 text-right font-display font-bold text-foreground tabular">
                        {line.runs}
                      </td>
                      <td className="py-2 pl-2 text-right text-muted tabular">{line.balls}</td>
                      <td className="py-2 pl-2 text-right text-muted tabular">{line.fours}</td>
                      <td className="py-2 pl-2 text-right text-muted tabular">{line.sixes}</td>
                      <td className="py-2 pl-2 text-right text-muted tabular">
                        {line.strikeRate.toFixed(2)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-2 text-[11px] text-muted tabular">
              Extras {innings.extras} · Run rate {innings.runRate.toFixed(2)}
            </p>
          </section>

          <section
            aria-labelledby={`bowling-title-${innings.innings}`}
            className="rounded-2xl border dugout border-foreground/10 p-4 sm:p-5"
          >
            <p className="font-display text-[11px] font-semibold uppercase tracking-[0.2em] text-muted">
              Bowling · {innings.bowlingTeam}
            </p>
            <h3
              id={`bowling-title-${innings.innings}`}
              className="mt-0.5 font-display text-base font-semibold tracking-tight text-foreground"
            >
              How {innings.bowlingTeam} bowled
            </h3>
            <div className="scroll-slim mt-3 overflow-x-auto">
              <table className="w-full min-w-[20rem] border-collapse text-left text-sm">
                <caption className="sr-only">
                  Bowling figures for {innings.bowlingTeam}, {inningsName}
                </caption>
                <thead>
                  <tr className="text-[10px] uppercase tracking-[0.14em] text-muted">
                    <th scope="col" className="w-full pb-2 pr-3 font-bold">
                      Bowler
                    </th>
                    <th scope="col" className="pb-2 pl-2 text-right font-bold">
                      O
                    </th>
                    <th scope="col" className="pb-2 pl-2 text-right font-bold">
                      R
                    </th>
                    <th scope="col" className="pb-2 pl-2 text-right font-bold">
                      W
                    </th>
                    <th scope="col" className="pb-2 pl-2 text-right font-bold">
                      Econ
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {scorecard.bowling.map((line) => (
                    <tr key={line.name} className="border-t border-foreground/10">
                      <th scope="row" className="py-2 pr-3 font-medium text-foreground">
                        {line.name}
                      </th>
                      <td className="py-2 pl-2 text-right text-muted tabular">{line.overs}</td>
                      <td className="py-2 pl-2 text-right text-muted tabular">{line.runs}</td>
                      <td className="py-2 pl-2 text-right font-display font-bold text-foreground tabular">
                        {line.wickets}
                      </td>
                      <td className="py-2 pl-2 text-right text-muted tabular">{line.economy.toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <div className="grid gap-3 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
            <section
              aria-labelledby={`overs-title-${innings.innings}`}
              className="rounded-2xl border dugout border-foreground/10 p-4 sm:p-5"
            >
              <p className="font-display text-[11px] font-semibold uppercase tracking-[0.2em] text-muted">Over by over</p>
              <h3
                id={`overs-title-${innings.innings}`}
                className="mt-0.5 font-display text-base font-semibold tracking-tight text-foreground"
              >
                Runs in each over
              </h3>
              <OverBars innings={innings} />
              <p className="mt-2 flex items-center gap-3 text-[11px] text-muted">
                <span className="inline-flex items-center gap-1.5">
                  <span aria-hidden="true" className="size-2 rounded-sm bg-accent/75" /> Scoring over
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span aria-hidden="true" className="size-2 rounded-sm bg-primary" /> Wicket over
                </span>
              </p>
            </section>

            <section
              aria-labelledby={`fow-title-${innings.innings}`}
              className="rounded-2xl border dugout border-foreground/10 p-4 sm:p-5"
            >
              <p className="font-display text-[11px] font-semibold uppercase tracking-[0.2em] text-muted">Fall of wickets</p>
              <h3
                id={`fow-title-${innings.innings}`}
                className="mt-0.5 font-display text-base font-semibold tracking-tight text-foreground"
              >
                {innings.fallOfWickets.length === 0
                  ? 'No wickets fell'
                  : `${innings.fallOfWickets.length} wicket${innings.fallOfWickets.length === 1 ? '' : 's'} down`}
              </h3>
              {innings.fallOfWickets.length === 0 ? (
                <p className="mt-3 text-sm text-muted">
                  {innings.battingTeam} batted the innings out without losing a wicket.
                </p>
              ) : (
                <ol className="mt-3 flex flex-col gap-2">
                  {innings.fallOfWickets.map((wicket) => (
                    <li
                      key={wicket.seq}
                      className="flex items-baseline justify-between gap-3 border-b border-foreground/10 pb-2 text-sm last:border-b-0 last:pb-0"
                    >
                      <span className="min-w-0">
                        <span className="font-semibold text-foreground">{wicket.batter}</span>{' '}
                        <span className="text-muted">
                          {wicket.wicketType} · {wicket.bowler}
                        </span>
                      </span>
                      <span className="shrink-0 font-display text-xs font-bold text-primary tabular">
                        {wicket.score}/{wicket.wickets}{' '}
                        <span className="font-sans font-medium text-muted">({wicket.label})</span>
                      </span>
                    </li>
                  ))}
                </ol>
              )}
            </section>
          </div>
        </>
      )}
    </div>
  )
}
