import { useState } from 'react'
import {
  ArrowRight,
  CalendarClock,
  ChevronDown,
  ChevronRight,
  History,
  RefreshCw,
  Trophy,
} from 'lucide-react'
import type { ArchiveGameSummary, Ball, MatchInfo, SeriesLedger } from '../types'
import { MATCH_ID } from '../lib/api'
import type { MatchStream } from '../lib/useMatchStream'
import { useArchive } from '../lib/useArchive'
import { ballAriaLabel, ballChipClass, ballChipText, dayLabel, formatClock, formatDateTime, teamNick } from '../lib/format'
import { cn } from '../lib/cn'
import { useMatchMoment } from '../lib/useMatchMoment'
import { MomentPopup } from './MomentPopup'

const liveChipBase =
  'relative z-10 inline-flex size-7 items-center justify-center rounded-full font-display text-xs font-bold leading-none tabular'

function LiveCardSkeleton() {
  return (
    <div className="rounded-3xl border dugout border-foreground/10 p-5 sm:p-6" aria-hidden="true">
      <div className="animate-pulse space-y-4">
        <div className="flex items-center justify-between">
          <div className="h-5 w-40 rounded-full bg-surface-2" />
          <div className="h-5 w-32 rounded-full bg-surface-2" />
        </div>
        <div className="space-y-2">
          <div className="h-3 w-52 rounded bg-surface-2/70" />
          <div className="h-12 w-44 rounded-xl bg-surface-2" />
          <div className="h-3 w-40 rounded bg-surface-2/70" />
        </div>
        <div className="h-5 w-72 max-w-full rounded bg-surface-2/60" />
      </div>
      <span className="sr-only">Loading the live match…</span>
    </div>
  )
}

function LiveMatchCard({ stream }: { stream: MatchStream }) {
  const { match, live, balls } = stream
  const moment = useMatchMoment(balls)

  if (!match || !live) {
    if (stream.loadError) {
      return (
        <div className="rounded-3xl border border-primary/40 bg-surface p-6 text-center">
          <p className="font-display text-lg font-bold text-foreground">The live match could not load</p>
          <p className="mx-auto mt-1 max-w-md text-sm text-muted">{stream.loadError}</p>
          <button
            type="button"
            onClick={stream.reconnect}
            className="mt-4 inline-flex h-10 items-center gap-2 rounded-xl bg-primary px-4 text-sm font-bold text-primary-foreground transition hover:brightness-110"
          >
            <RefreshCw className="size-4" aria-hidden="true" /> Try again
          </button>
        </div>
      )
    }
    return <LiveCardSkeleton />
  }

  const overDeliveries = balls.filter(
    (ball) => ball.cycle === live.cycle && ball.innings === live.innings && ball.over === live.over,
  )
  const runsNeeded = live.target != null ? live.target - live.runs : null
  const ballsLeft = Math.max(0, match.oversPerInnings * 6 - live.legalBalls)
  const inningsLabel = live.innings === 1 ? '1st innings' : '2nd innings'

  return (
    <a
      href="#/live"
      className="group relative block overflow-hidden rounded-3xl border border-primary/30 bg-surface shadow-[0_24px_60px_rgba(0,0,0,0.35)] transition hover:border-primary/60"
    >
      <div aria-hidden="true" className="stadium-hero pointer-events-none absolute inset-0" />
      <div aria-hidden="true" className="stadium-shade pointer-events-none absolute inset-0" />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-primary/80 to-transparent"
      />
      <div className="relative p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-accent/50 bg-accent/15 px-2.5 py-1 font-display text-[12px] font-bold uppercase leading-none tracking-[0.16em] text-accent">
              <span aria-hidden="true" className="size-1.5 animate-pulse rounded-full bg-accent" />
              Live now
            </span>
            <span className="font-display text-[12px] font-semibold uppercase tracking-[0.18em] text-muted">
              Game {live.cycle} · {inningsLabel}
            </span>
          </div>
          <span className="inline-flex items-center gap-1.5 text-sm font-bold text-primary transition-all group-hover:gap-2.5">
            Open live match <ArrowRight className="size-4" aria-hidden="true" />
          </span>
        </div>

        <div className="mt-4 flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
          <div className="min-w-0">
            <p className="text-sm font-medium text-muted">
              <span className="text-foreground">{live.battingTeam}</span> batting
              <span aria-hidden="true" className="mx-1.5 text-line">
                ·
              </span>
              vs {live.bowlingTeam}
            </p>
            <div key={`${live.cycle}-${live.innings}-${live.runs}-${live.wickets}`} className="mt-1 flex animate-score-pop items-baseline gap-1 font-display">
              <span className="text-[64px] font-extrabold leading-[0.8] tracking-[-0.02em] text-foreground tabular [text-shadow:0_6px_30px_rgba(0,0,0,0.5)] sm:text-[76px]">
                {live.runs}
              </span>
              <span className="led-glow text-[38px] font-extrabold leading-none text-primary tabular sm:text-[46px]">/{live.wickets}</span>
            </div>
            <p className="mt-2 text-sm text-muted tabular">
              Overs <span className="font-bold text-foreground">{live.overs}</span> / {match.oversPerInnings}
              <span aria-hidden="true" className="mx-1.5 text-line">
                |
              </span>
              CRR <span className="font-semibold text-foreground">{live.runRate.toFixed(2)}</span>
            </p>
          </div>

          <div className="min-w-0 rounded-2xl border border-foreground/10 bg-background/50 p-3">
            <p className="font-display text-[12px] font-semibold uppercase tracking-[0.16em] text-muted">
              This over · <span className="text-foreground">{live.bowler}</span>
            </p>
            <div className="relative mt-2.5">
              <span
                aria-hidden="true"
                className="absolute inset-x-3 top-1/2 h-0.5 -translate-y-1/2 rounded-full bg-gradient-to-r from-transparent via-line to-transparent"
              />
              <ol className="relative flex flex-wrap items-center gap-1.5" aria-label="Deliveries in the current over">
                {overDeliveries.map((ball) => (
                  <li
                    key={ball.seq}
                    aria-label={ballAriaLabel(ball)}
                    title={`${ball.label} · ${ball.batter} vs ${ball.bowler}`}
                    className={cn(liveChipBase, ballChipClass(ball))}
                  >
                    <span aria-hidden="true">{ballChipText(ball)}</span>
                  </li>
                ))}
                {overDeliveries.length === 0 && <li className="text-xs text-muted">New over starting…</li>}
              </ol>
            </div>
          </div>
        </div>

        <p className="mt-4 flex flex-wrap items-baseline gap-x-1.5 rounded-xl border border-primary/30 bg-background/55 px-3.5 py-2.5 text-sm text-muted">
          {runsNeeded != null && live.target != null ? (
            runsNeeded <= 0 ? (
              <span className="font-display text-base font-bold uppercase tracking-[0.04em] text-accent">
                Target chased — {live.battingTeam} have won it.
              </span>
            ) : (
              <>
                <span className="font-display text-base font-bold uppercase tracking-[0.04em] text-foreground">{live.battingTeam}</span> need{' '}
                <span className="font-display text-lg font-bold text-primary tabular">{runsNeeded}</span> off{' '}
                <span className="font-display text-lg font-bold text-foreground tabular">{ballsLeft}</span> balls to beat{' '}
                <span className="font-display text-lg font-bold text-foreground tabular">{live.target}</span>
              </>
            )
          ) : (
            <>
              <span className="font-semibold text-foreground">{live.battingTeam}</span> are setting a total —{' '}
              <span className="font-semibold text-foreground">{live.striker}</span> on strike.
            </>
          )}
        </p>
      </div>
      <MomentPopup moment={moment} />
    </a>
  )
}

function SeriesLedgerCard({ series, match }: { series: SeriesLedger; match: MatchInfo }) {
  const teamANick = teamNick(match.teamA)
  const teamBNick = teamNick(match.teamB)
  const cells = [
    {
      label: 'Games archived',
      value: String(series.gamesPlayed),
      note:
        series.averageFirstInnings != null
          ? `Avg 1st innings ${series.averageFirstInnings.toFixed(1)}`
          : 'The first game is live now',
    },
    { label: `${teamANick} wins`, value: String(series.teamAWins), note: match.teamAShort },
    { label: `${teamBNick} wins`, value: String(series.teamBWins), note: match.teamBShort },
    {
      label: 'Highest total',
      value: series.highestTotal ? `${series.highestTotal.runs}/${series.highestTotal.wickets}` : '—',
      note: series.highestTotal
        ? `${series.highestTotal.teamShort} · ${series.highestTotal.overs} ov · Game ${series.highestTotal.gameNumber}`
        : 'No finished games yet',
    },
  ]

  return (
      <section
        aria-labelledby="ledger-title"
        className="dugout relative overflow-hidden rounded-2xl border border-foreground/10 shadow-[inset_0_1px_0_rgba(245,241,227,0.06)]"
      >
        <header className="flex flex-wrap items-center justify-between gap-2 px-4 pt-4 sm:px-5 sm:pt-5">
          <div>
            <p className="font-display text-[11px] font-semibold uppercase tracking-[0.2em] text-primary">Series ledger</p>
            <h2
              id="ledger-title"
              className="mt-1 font-display text-xl font-bold uppercase leading-tight tracking-[0.03em] text-foreground"
            >
              {match.title} · {series.gamesPlayed + 1} games in
            </h2>
          </div>
        {series.streak.team && (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-accent/30 bg-accent/10 px-2.5 py-1 text-[11px] font-semibold text-accent">
            <Trophy className="size-3" aria-hidden="true" />
            {series.streak.length > 1
              ? `${teamNick(series.streak.team)} have won the last ${series.streak.length}`
              : `${teamNick(series.streak.team)} won the last game`}
          </span>
        )}
      </header>
      <dl className="mt-3 grid grid-cols-2 gap-px overflow-hidden rounded-b-2xl border-t border-foreground/10 bg-line/60 sm:grid-cols-4">
        {cells.map((cell) => (
          <div key={cell.label} className="bg-surface px-4 py-3.5 sm:px-5">
            <dt className="font-display text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">{cell.label}</dt>
            <dd className="mt-1 font-display text-2xl font-bold text-foreground tabular">{cell.value}</dd>
            <dd className="mt-0.5 truncate text-[11px] text-muted">{cell.note}</dd>
          </div>
        ))}
      </dl>
      {series.ties > 0 && (
        <p className="px-4 pb-4 text-xs text-muted sm:px-5">
          {series.ties} tied game{series.ties === 1 ? '' : 's'} in this series.
        </p>
      )}
    </section>
  )
}

function PastGameRow({ game }: { game: ArchiveGameSummary }) {
  const when = game.completedAt ?? game.startedAt
  return (
    <li>
      <a
        href={`#/archive/${game.gameNumber}`}
        className="group grid gap-3 rounded-2xl border border-foreground/10 bg-background/40 p-4 transition hover:border-primary/50 hover:bg-surface-2/60 sm:grid-cols-[auto_minmax(0,1fr)_minmax(0,16rem)] sm:items-center sm:gap-4"
      >
        <div className="flex items-center justify-between gap-2 sm:flex-col sm:items-start sm:justify-center sm:gap-0">
          <span className="flex items-baseline gap-1.5 sm:flex-col sm:gap-0">
            <span className="text-[9px] font-bold uppercase tracking-[0.18em] text-muted">Game</span>
            <span className="font-display text-2xl font-extrabold leading-none text-primary tabular">
              {game.gameNumber}
            </span>
          </span>
          <span className="text-[11px] font-medium text-muted tabular sm:hidden" title={formatDateTime(when)}>
            {formatClock(when)}
          </span>
        </div>

        <div className="flex min-w-0 flex-col gap-1.5">
          {game.innings.map((innings) => {
            const isWinner = game.winner === innings.battingTeam
            return (
              <div key={innings.innings} className="flex items-center justify-between gap-3">
                <span
                  className={cn(
                    'flex min-w-0 items-center gap-2 text-sm',
                    isWinner ? 'font-semibold text-foreground' : 'text-muted',
                  )}
                >
                  <span
                    className={cn(
                      'grid size-6 shrink-0 place-items-center rounded-md text-[9px] font-extrabold tracking-wide',
                      isWinner ? 'bg-primary/15 text-primary' : 'bg-surface-2 text-muted',
                    )}
                  >
                    {innings.battingTeamShort}
                  </span>
                  <span className="truncate">{innings.battingTeam}</span>
                </span>
                <span
                  className={cn(
                    'shrink-0 font-display text-sm font-bold tabular',
                    isWinner ? 'text-foreground' : 'text-muted',
                  )}
                >
                  {innings.runs}
                  <span className="text-muted">/{innings.wickets}</span>
                  <span className="ml-1.5 font-sans text-[11px] font-medium text-muted">({innings.overs})</span>
                </span>
              </div>
            )
          })}
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-foreground/10 pt-2.5 sm:flex-col sm:items-end sm:gap-1.5 sm:border-t-0 sm:pt-0 sm:text-right">
          <p className={cn('text-sm font-semibold leading-snug text-pretty', game.winner ? 'text-foreground' : 'text-muted')}>
            {game.result ?? 'Result unavailable'}
          </p>
          <div className="flex shrink-0 items-center gap-2">
            <span
              className={cn(
                'rounded-full border px-2 py-0.5 font-display text-[10px] font-bold uppercase tracking-[0.14em]',
                game.hasScorecard
                  ? 'border-accent/30 bg-accent/10 text-accent'
                  : 'border-line bg-surface-2/70 text-muted',
              )}
            >
              {game.hasScorecard ? 'Full scorecard' : 'Summary'}
            </span>
            <span className="hidden text-[11px] text-muted tabular sm:inline" title={formatDateTime(when)}>
              {formatClock(when)}
            </span>
            <ChevronRight
              className="size-4 text-muted transition group-hover:translate-x-0.5 group-hover:text-primary"
              aria-hidden="true"
            />
          </div>
        </div>
      </a>
    </li>
  )
}

function ArchiveListSkeleton() {
  return (
    <div className="flex flex-col gap-2" aria-hidden="true">
      {[0, 1, 2, 3].map((index) => (
        <div key={index} className="animate-pulse rounded-2xl border border-foreground/10 bg-background/40 p-4">
          <div className="flex items-center gap-4">
            <div className="size-10 shrink-0 rounded-xl bg-surface-2" />
            <div className="flex-1 space-y-2">
              <div className="h-3.5 w-2/3 rounded bg-surface-2" />
              <div className="h-3.5 w-1/2 rounded bg-surface-2/70" />
            </div>
            <div className="hidden h-4 w-40 rounded bg-surface-2 sm:block" />
          </div>
        </div>
      ))}
      <span className="sr-only">Loading past games…</span>
    </div>
  )
}

export function MatchCentre({ stream }: { stream: MatchStream }) {
  const { data, loading, error, retry } = useArchive(MATCH_ID, stream.live?.cycle ?? null)
  const [filter, setFilter] = useState<'all' | 'detailed'>('all')
  const [visible, setVisible] = useState(12)

  const games = data?.games ?? []
  const filtered = filter === 'detailed' ? games.filter((game) => game.hasScorecard) : games
  const shown = filtered.slice(0, visible)

  const groups: Array<{ label: string; games: ArchiveGameSummary[] }> = []
  for (const game of shown) {
    const label = dayLabel(game.completedAt ?? game.startedAt)
    const last = groups[groups.length - 1]
    if (last && last.label === label) last.games.push(game)
    else groups.push({ label, games: [game] })
  }

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-4">
      <section className="flex flex-col gap-1.5">
        <p className="font-display text-[12px] font-semibold uppercase tracking-[0.22em] text-primary">Match centre</p>
        <h1 className="font-display text-3xl font-extrabold uppercase leading-[0.95] tracking-[0.01em] text-foreground text-balance sm:text-4xl">
          Every game of the series, live and archived
        </h1>
        <p className="max-w-2xl text-sm leading-relaxed text-muted text-pretty">
          Drop into the game in progress, or rewind to any finished match for the final score, AI innings
          summaries and — for recent games — the full ball-by-ball scorecard and a replay.
        </p>
      </section>

      <LiveMatchCard stream={stream} />

      {data && <SeriesLedgerCard series={data.series} match={data.match} />}

      <section
        aria-labelledby="past-games-title"
        className="dugout relative overflow-hidden rounded-2xl border border-foreground/10 shadow-[inset_0_1px_0_rgba(245,241,227,0.06)]"
      >
        <header className="flex flex-wrap items-end justify-between gap-3 px-4 pt-4 sm:px-5 sm:pt-5">
          <div>
            <p className="flex items-center gap-1.5 font-display text-[11px] font-semibold uppercase tracking-[0.2em] text-primary">
              <History className="size-3" aria-hidden="true" /> Archive
            </p>
            <h2
              id="past-games-title"
              className="mt-1 font-display text-xl font-bold uppercase leading-tight tracking-[0.03em] text-foreground"
            >
              Past games
            </h2>
            <p className="mt-0.5 text-xs text-muted">
              {data
                ? `Newest first · ${games.length} finished game${games.length === 1 ? '' : 's'}`
                : 'Newest first'}
            </p>
          </div>
          <div
            role="group"
            aria-label="Filter past games"
            className="flex items-center gap-1 rounded-full border border-foreground/10 bg-background/50 p-1"
          >
            {(['all', 'detailed'] as const).map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={filter === value}
                onClick={() => {
                  setFilter(value)
                  setVisible(12)
                }}
                className={cn(
                  'h-7 rounded-full px-3 text-xs font-semibold transition',
                  filter === value
                    ? 'bg-primary text-primary-foreground'
                    : 'text-muted hover:text-foreground',
                )}
              >
                {value === 'all' ? 'All games' : 'Full scorecard'}
              </button>
            ))}
          </div>
        </header>

        <div className="px-4 pb-4 pt-3 sm:px-5 sm:pb-5">
          {loading && !data && <ArchiveListSkeleton />}

          {error && !data && (
            <div className="rounded-xl border border-primary/40 bg-primary/10 px-4 py-5 text-center">
              <p className="text-sm font-semibold text-foreground">Could not load the match archive</p>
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

          {data && games.length === 0 && (
            <div className="rounded-xl border border-dashed border-line px-4 py-8 text-center">
              <p className="font-display text-sm font-semibold text-foreground">No finished games yet</p>
              <p className="mt-1 text-sm text-muted">
                The first one lands here the moment the live game ends.
              </p>
            </div>
          )}

          {data && games.length > 0 && filtered.length === 0 && (
            <div className="rounded-xl border border-dashed border-line px-4 py-8 text-center">
              <p className="font-display text-sm font-semibold text-foreground">No full scorecards yet</p>
              <p className="mt-1 text-sm text-muted">
                Ball-by-ball detail is kept for recent games. The next finished game will be the first one here.
              </p>
            </div>
          )}

          {groups.map((group) => (
            <section key={group.label} aria-label={group.label} className="mt-4 first:mt-0">
              <h3 className="flex items-center gap-2 font-display text-[11px] font-semibold uppercase tracking-[0.18em] text-muted">
                <CalendarClock className="size-3" aria-hidden="true" />
                {group.label}
                <span className="h-px flex-1 bg-line/60" aria-hidden="true" />
              </h3>
              <ol className="mt-2 flex flex-col gap-2">
                {group.games.map((game) => (
                  <PastGameRow key={game.gameNumber} game={game} />
                ))}
              </ol>
            </section>
          ))}

          {filtered.length > visible && (
            <button
              type="button"
              onClick={() => setVisible((count) => count + 12)}
              className="mt-4 inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-xl border border-line bg-background/50 text-sm font-semibold text-foreground transition hover:border-primary/50"
            >
              Show older games <ChevronDown className="size-4" aria-hidden="true" />
            </button>
          )}
        </div>
      </section>
    </div>
  )
}
