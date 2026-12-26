import { ChevronRight, RefreshCw } from 'lucide-react'
import type { MatchInfo, ScorecardInnings } from '../types'
import { useLiveScorecard } from '../lib/useMatchData'
import { cn } from '../lib/cn'

function PlayerName({
  name,
  subtitle,
  onSelectPlayer,
}: {
  name: string
  subtitle?: string
  onSelectPlayer?: (name: string) => void
}) {
  const label = (
    <>
      <span className="block">{name}</span>
      {subtitle && <span className="block text-[11px] font-normal text-muted">{subtitle}</span>}
    </>
  )
  if (!onSelectPlayer) {
    return (
      <th scope="row" className="py-2 pr-3 text-left font-medium text-foreground">
        {label}
      </th>
    )
  }
  return (
    <th scope="row" className="py-2 pr-3 text-left font-medium text-foreground">
      <button
        type="button"
        onClick={() => onSelectPlayer(name)}
        aria-label={`View ${name} tournament stats`}
        className="group inline-flex items-start gap-1 text-left transition hover:text-primary"
      >
        <span>{label}</span>
        <ChevronRight
          className="mt-1 size-3.5 shrink-0 text-muted transition group-hover:translate-x-0.5 group-hover:text-primary"
          aria-hidden="true"
        />
      </button>
    </th>
  )
}

function InningsCard({
  innings,
  onSelectPlayer,
}: {
  innings: ScorecardInnings
  onSelectPlayer?: (name: string) => void
}) {
  const { scorecard } = innings
  return (
    <section
      aria-labelledby={`live-scorecard-innings-${innings.innings}`}
      className="rounded-2xl border dugout border-foreground/10"
    >
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-foreground/10 px-4 py-3.5 sm:px-5">
        <div className="flex min-w-0 items-center gap-3">
          <span
            aria-hidden="true"
            className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/15 font-display text-xs font-extrabold tracking-wide text-primary"
          >
            {innings.battingTeamShort}
          </span>
          <div className="min-w-0">
            <p className="font-display text-[11px] font-semibold uppercase tracking-[0.18em] text-muted">
              {innings.innings === 1 ? '1st innings' : '2nd innings'}
              {innings.current && (
                <span className="ml-2 inline-flex items-center gap-1 text-accent">
                  <span aria-hidden="true" className="size-1.5 animate-pulse rounded-full bg-accent" />
                  Live
                </span>
              )}
            </p>
            <h3
              id={`live-scorecard-innings-${innings.innings}`}
              className="truncate font-display text-base font-semibold tracking-tight text-foreground"
            >
              {innings.battingTeam}
            </h3>
          </div>
        </div>
        <div className="text-right">
          <p className="font-display text-2xl font-extrabold leading-none text-foreground tabular">
            {innings.runs}
            <span className="text-muted/80">/{innings.wickets}</span>
          </p>
          <p className="mt-1 text-[11px] text-muted tabular">
            {innings.overs} ov · RR {innings.runRate.toFixed(2)}
          </p>
        </div>
      </header>

      <div className="px-4 py-3 sm:px-5">
        <p className="font-display text-[11px] font-semibold uppercase tracking-[0.18em] text-muted">Batting</p>
        <div className="scroll-slim mt-2 overflow-x-auto">
          <table className="w-full min-w-[20rem] border-collapse text-left text-[13px] sm:min-w-[27rem] sm:text-sm">
            <caption className="sr-only">
              Batting scorecard for {innings.battingTeam}, {innings.innings === 1 ? '1st innings' : '2nd innings'}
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
                  <PlayerName
                    name={line.name}
                    subtitle={line.out ? (line.dismissal ? `out (${line.dismissal})` : 'out') : 'not out'}
                    onSelectPlayer={onSelectPlayer}
                  />
                  <td className="py-2 pl-2 text-right font-display font-bold text-foreground tabular">{line.runs}</td>
                  <td className="py-2 pl-2 text-right text-muted tabular">{line.balls}</td>
                  <td className="py-2 pl-2 text-right text-muted tabular">{line.fours}</td>
                  <td className="py-2 pl-2 text-right text-muted tabular">{line.sixes}</td>
                  <td className="py-2 pl-2 text-right text-muted tabular">{line.strikeRate.toFixed(2)}</td>
                </tr>
              ))}
              {scorecard.batting.length === 0 && (
                <tr className="border-t border-foreground/10">
                  <td colSpan={6} className="py-3 text-sm text-muted">
                    No balls faced yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-[11px] text-muted tabular">Extras {innings.extras}</p>

        <p className="mt-5 font-display text-[11px] font-semibold uppercase tracking-[0.18em] text-muted">
          Bowling · {innings.bowlingTeam}
        </p>
        <div className="scroll-slim mt-2 overflow-x-auto">
          <table className="w-full min-w-[17rem] border-collapse text-left text-[13px] sm:min-w-[22rem] sm:text-sm">
            <caption className="sr-only">Bowling figures for {innings.bowlingTeam}</caption>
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
                  <PlayerName name={line.name} onSelectPlayer={onSelectPlayer} />
                  <td className="py-2 pl-2 text-right text-muted tabular">{line.overs}</td>
                  <td className="py-2 pl-2 text-right text-muted tabular">{line.runs}</td>
                  <td className="py-2 pl-2 text-right font-display font-bold text-foreground tabular">{line.wickets}</td>
                  <td className="py-2 pl-2 text-right text-muted tabular">{line.economy.toFixed(2)}</td>
                </tr>
              ))}
              {scorecard.bowling.length === 0 && (
                <tr className="border-t border-foreground/10">
                  <td colSpan={5} className="py-3 text-sm text-muted">
                    No overs bowled yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  )
}

function ScorecardSkeleton() {
  return (
    <div className="animate-pulse space-y-3" aria-hidden="true">
      {[0, 1].map((index) => (
        <div key={index} className="rounded-2xl border dugout border-foreground/10 p-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="size-10 rounded-xl bg-surface-2" />
              <div className="space-y-2">
                <div className="h-3 w-24 rounded bg-surface-2/70" />
                <div className="h-4 w-36 rounded bg-surface-2" />
              </div>
            </div>
            <div className="h-7 w-20 rounded bg-surface-2" />
          </div>
          <div className="mt-4 space-y-2.5">
            <div className="h-3.5 w-full rounded bg-surface-2/60" />
            <div className="h-3.5 w-11/12 rounded bg-surface-2/60" />
            <div className="h-3.5 w-10/12 rounded bg-surface-2/60" />
          </div>
        </div>
      ))}
      <span className="sr-only">Loading the live scorecard…</span>
    </div>
  )
}

export function ScorecardPanel({
  matchId,
  match,
  refreshKey,
  onSelectPlayer,
}: {
  matchId: string
  match: MatchInfo
  refreshKey: string | null
  onSelectPlayer: (name: string) => void
}) {
  const { data, loading, error, retry } = useLiveScorecard(matchId, refreshKey)

  return (
    <div className="flex flex-col gap-3">
      <header className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <p className="font-display text-[11px] font-semibold uppercase tracking-[0.2em] text-primary">Scorecard</p>
          <h2 className="mt-1 font-display text-xl font-bold uppercase leading-tight tracking-[0.03em] text-foreground sm:text-2xl">
            {match.teamA} vs {match.teamB}
          </h2>
          <p className="mt-0.5 text-xs text-muted">Tap any player for their tournament profile.</p>
        </div>
        {data && (
          <span className="rounded-full border border-line bg-surface px-2.5 py-1 text-[11px] font-semibold text-muted">
            Game {data.cycle}
          </span>
        )}
      </header>

      {loading && !data && <ScorecardSkeleton />}

      {error && !data && (
        <div className="rounded-2xl border border-primary/40 bg-primary/10 px-4 py-5 text-center">
          <p className="text-sm font-semibold text-foreground">Could not load the scorecard</p>
          <p className="mt-1 text-sm text-muted">{error}</p>
          <button
            type="button"
            onClick={retry}
            className="mt-3 inline-flex h-9 items-center gap-1.5 rounded-full bg-primary px-3.5 text-sm font-bold text-primary-foreground transition hover:brightness-110"
          >
            <RefreshCw className="size-3.5" aria-hidden="true" /> Retry
          </button>
        </div>
      )}

      {data?.innings.map((innings) => (
        <InningsCard key={innings.innings} innings={innings} onSelectPlayer={onSelectPlayer} />
      ))}

      {data && (
        <p className={cn('px-1 text-[11px] leading-relaxed text-muted')}>
          Live figures refresh with every delivery. Completed innings are kept for the whole game.
        </p>
      )}
    </div>
  )
}
