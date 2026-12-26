import { useEffect, useState, type KeyboardEvent, type ReactNode } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Film,
  History,
  MapPin,
  RefreshCw,
  Sparkles,
  Trophy,
} from 'lucide-react'
import type { ArchiveGameDetail, MatchInfo, PlayerOfMatch } from '../types'
import { useArchiveGame } from '../lib/useArchive'
import { formatDateTime, teamNick } from '../lib/format'
import { cn } from '../lib/cn'
import { InningsBreakdown } from './InningsBreakdown'
import { ReplayPanel } from './ReplayPanel'

const primaryButton =
  'inline-flex h-10 items-center gap-1.5 rounded-xl bg-primary px-4 text-sm font-bold text-primary-foreground transition hover:brightness-110'
const quietButton =
  'inline-flex h-10 items-center gap-1.5 rounded-xl border border-line bg-surface px-4 text-sm font-semibold text-muted transition hover:border-primary/50 hover:text-foreground'

function resultNarrative(match: MatchInfo, game: ArchiveGameDetail): string {
  const first = game.innings[0]
  const second = game.innings[1]
  if (!first || !second) return ''
  if (!game.winner) return `Scores level at ${first.runs}.`
  if (game.winner === second.battingTeam) {
    const ballsLeft = Math.max(0, match.oversPerInnings * 6 - second.legalBalls)
    return `Chased down ${second.target ?? first.runs + 1} with ${ballsLeft} ball${ballsLeft === 1 ? '' : 's'} to spare.`
  }
  return `Defended ${first.runs}/${first.wickets} in ${first.overs} overs.`
}

function potmLine(player: PlayerOfMatch): string {
  const parts: string[] = []
  if (player.balls > 0) {
    parts.push(`${player.runs} run${player.runs === 1 ? '' : 's'} off ${player.balls} ball${player.balls === 1 ? '' : 's'}`)
  }
  if (player.ballsBowled > 0) {
    const overs = `${Math.floor(player.ballsBowled / 6)}.${player.ballsBowled % 6}`
    parts.push(`${player.wickets} wicket${player.wickets === 1 ? '' : 's'} for ${player.runsConceded} in ${overs} overs`)
  }
  return parts.join(' · ') || 'Decisive all-round contribution'
}

function BackLink() {
  return (
    <a
      href="#/"
      className="inline-flex h-9 items-center gap-1.5 rounded-full border border-line bg-surface px-3.5 text-sm font-semibold text-muted transition hover:border-primary/50 hover:text-foreground"
    >
      <ArrowLeft className="size-4" aria-hidden="true" /> All matches
    </a>
  )
}

function ArchiveNotice({
  title,
  body,
  action,
}: {
  title: string
  body: string
  action?: ReactNode
}) {
  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-4">
      <div>
        <BackLink />
      </div>
      <div className="rounded-3xl border dugout border-foreground/10 p-6 text-center shadow-[inset_0_1px_0_rgba(245,241,227,0.06)] sm:p-8">
        <p className="font-display text-xl font-bold text-foreground text-balance">{title}</p>
        <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-muted text-pretty">{body}</p>
        {action && <div className="mt-4 flex flex-wrap justify-center gap-2">{action}</div>}
      </div>
    </div>
  )
}

function ArchiveSkeleton() {
  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-4" aria-hidden="true">
      <div className="flex items-center justify-between">
        <div className="h-9 w-32 rounded-full bg-surface" />
        <div className="h-9 w-44 rounded-full bg-surface" />
      </div>
      <div className="animate-pulse rounded-3xl border dugout border-foreground/10 p-5 sm:p-6">
        <div className="space-y-5">
          <div className="space-y-2">
            <div className="h-2.5 w-36 rounded bg-surface-2" />
            <div className="h-6 w-72 max-w-full rounded bg-surface-2" />
            <div className="h-3 w-56 rounded bg-surface-2/70" />
          </div>
          <div className="h-20 rounded-2xl bg-background/60" />
          <div className="h-20 rounded-2xl bg-background/60" />
          <div className="h-14 rounded-2xl bg-surface-2/60" />
        </div>
      </div>
      <div className="animate-pulse rounded-2xl border dugout border-foreground/10 p-5">
        <div className="h-4 w-40 rounded bg-surface-2" />
        <div className="mt-4 space-y-3">
          <div className="h-3.5 w-full rounded bg-surface-2/70" />
          <div className="h-3.5 w-4/5 rounded bg-surface-2/70" />
          <div className="h-3.5 w-3/5 rounded bg-surface-2/60" />
        </div>
      </div>
      <span className="sr-only">Loading the game scorecard…</span>
    </div>
  )
}

export function ArchiveGame({
  matchId,
  gameNumber,
  liveCycle,
}: {
  matchId: string
  gameNumber: number
  liveCycle: number | null
}) {
  const { state, retry } = useArchiveGame(gameNumber, matchId)
  const [tab, setTab] = useState<1 | 2>(1)

  useEffect(() => {
    if (state.status === 'ready') {
      document.title = `Game ${gameNumber} · ${state.data.game.result ?? 'Final'} — Krikbuzz Archive`
    }
  }, [state, gameNumber])

  if (state.status === 'loading') return <ArchiveSkeleton />

  if (state.status === 'error') {
    return (
      <ArchiveNotice
        title="This game could not be loaded"
        body={state.message}
        action={
          <button type="button" onClick={retry} className={primaryButton}>
            <RefreshCw className="size-4" aria-hidden="true" /> Try again
          </button>
        }
      />
    )
  }

  if (state.status === 'live') {
    return (
      <ArchiveNotice
        title={`Game ${state.liveGameNumber} is live right now`}
        body="This game is still being played. Head to the live match centre for the real-time scoreboard, crowd calls, commentary and fan chat."
        action={
          <a href="#/live" className={primaryButton}>
            Open live match centre <ArrowRight className="size-4" aria-hidden="true" />
          </a>
        }
      />
    )
  }

  if (state.status === 'missing') {
    return (
      <ArchiveNotice
        title="That game is not in the archive"
        body={
          liveCycle != null && gameNumber >= liveCycle
            ? 'It has not been played yet. The current game is live — its scorecard will be archived the moment it ends.'
            : 'We could not find a finished game with that number. Browse the match centre to see every archived game.'
        }
        action={
          <a href="#/" className={primaryButton}>
            Back to all matches
          </a>
        }
      />
    )
  }

  const { match, game } = state.data
  const activeInnings = game.innings.find((innings) => innings.innings === tab) ?? game.innings[0]
  const when = game.completedAt ?? game.startedAt

  const onTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, current: 1 | 2) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    event.preventDefault()
    const next = current === 1 ? 2 : 1
    setTab(next)
    document.getElementById(`innings-tab-${next}`)?.focus()
  }

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <BackLink />
        <nav aria-label="Game navigation" className="flex items-center gap-2">
          {game.olderGame != null && (
            <a
              href={`#/archive/${game.olderGame}`}
              className="inline-flex h-9 items-center gap-1 rounded-full border border-line bg-surface px-3 text-xs font-semibold text-muted transition hover:border-primary/50 hover:text-foreground"
            >
              <ChevronLeft className="size-3.5" aria-hidden="true" /> Game {game.olderGame}
            </a>
          )}
          {game.newerGame != null ? (
            <a
              href={`#/archive/${game.newerGame}`}
              className="inline-flex h-9 items-center gap-1 rounded-full border border-line bg-surface px-3 text-xs font-semibold text-muted transition hover:border-primary/50 hover:text-foreground"
            >
              Game {game.newerGame} <ChevronRight className="size-3.5" aria-hidden="true" />
            </a>
          ) : (
            <a
              href="#/live"
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-accent/30 bg-accent/10 px-3 text-xs font-semibold text-accent transition hover:border-accent/60"
            >
              <span aria-hidden="true" className="size-1.5 animate-pulse rounded-full bg-accent" /> Live now
            </a>
          )}
        </nav>
      </div>

      <section
        aria-labelledby="archive-title"
        className="relative overflow-hidden rounded-3xl border dugout border-foreground/10 shadow-[inset_0_1px_0_rgba(245,241,227,0.06)]"
      >
        <div
          aria-hidden="true"
          className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-primary/70 to-transparent"
        />
        <div className="p-5 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="font-display text-[11px] font-semibold uppercase tracking-[0.2em] text-primary">
                Final · Game {game.gameNumber}
              </p>
              <h1
                id="archive-title"
                className="mt-1 font-display text-2xl font-bold uppercase leading-tight tracking-[0.03em] text-foreground sm:text-3xl"
              >
                {game.teamA} <span className="font-semibold text-muted">vs</span> {game.teamB}
              </h1>
              <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
                <span className="inline-flex items-center gap-1">
                  <MapPin className="size-3.5" aria-hidden="true" /> {game.venue}
                </span>
                <span aria-hidden="true" className="text-line">
                  ·
                </span>
                <span className="inline-flex items-center gap-1">
                  <CalendarDays className="size-3.5" aria-hidden="true" /> {formatDateTime(when)}
                </span>
                <span aria-hidden="true" className="text-line">
                  ·
                </span>
                <span>{match.oversPerInnings} overs</span>
              </p>
            </div>
            <span
              className={cn(
                'inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold',
                game.hasScorecard
                  ? 'border-accent/30 bg-accent/10 text-accent'
                  : 'border-line bg-surface-2/70 text-muted',
              )}
            >
              {game.hasScorecard ? (
                <Film className="size-3.5" aria-hidden="true" />
              ) : (
                <History className="size-3.5" aria-hidden="true" />
              )}
              {game.hasScorecard ? 'Full scorecard & replay' : 'Summary archive'}
            </span>
          </div>

          <div className="mt-5 flex flex-col gap-2.5">
            {game.innings.map((innings) => {
              const isWinner = game.winner === innings.battingTeam
              return (
                <div
                  key={innings.innings}
                  className={cn(
                    'flex items-center justify-between gap-3 rounded-2xl border px-4 py-3',
                    isWinner ? 'border-accent/35 bg-accent/[0.07]' : 'border-foreground/10 bg-background/40',
                  )}
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span
                      className={cn(
                        'grid size-10 shrink-0 place-items-center rounded-xl font-display text-xs font-extrabold tracking-wide',
                        isWinner ? 'bg-primary/15 text-primary' : 'bg-surface-2 text-muted',
                      )}
                    >
                      {innings.battingTeamShort}
                    </span>
                    <div className="min-w-0">
                      <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm font-semibold text-foreground">
                        <span className="truncate">{innings.battingTeam}</span>
                        {isWinner && (
                          <span className="rounded bg-accent/15 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-accent">
                            Winner
                          </span>
                        )}
                      </p>
                      <p className="text-[11px] text-muted">
                        {innings.innings === 1
                          ? '1st innings'
                          : `2nd innings${innings.target != null ? ` · target ${innings.target}` : ''}`}
                      </p>
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <p
                      className={cn(
                        'font-display text-2xl font-extrabold leading-none tabular sm:text-3xl',
                        isWinner ? 'text-foreground' : 'text-muted',
                      )}
                    >
                      {innings.runs}
                      <span className="text-muted/80">/{innings.wickets}</span>
                    </p>
                    <p className="mt-1 text-[11px] text-muted tabular">
                      {innings.overs} ov · RR {innings.runRate.toFixed(2)}
                    </p>
                  </div>
                </div>
              )
            })}
          </div>

          <div className="mt-4 flex items-start gap-2.5 rounded-2xl border border-primary/30 bg-primary/10 px-4 py-3">
            <Trophy className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
            <div>
              <p className="font-display text-base font-bold text-foreground text-balance">
                {game.result ?? 'Result unavailable'}
              </p>
              <p className="mt-0.5 text-xs text-muted">
                {game.winner ? `${teamNick(game.winner)}: ${resultNarrative(match, game)}` : resultNarrative(match, game)}
              </p>
            </div>
          </div>
        </div>
      </section>

      {game.hasScorecard && game.balls.length > 0 && <ReplayPanel match={match} game={game} />}

      <section aria-label={`Innings detail for game ${game.gameNumber}`} className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 font-display text-xl font-bold uppercase leading-tight tracking-[0.03em] text-foreground sm:text-2xl">
            <Sparkles className="size-4 text-primary" aria-hidden="true" /> Innings breakdown
          </h2>
          <div
            role="tablist"
            aria-label="Choose an innings"
            className="flex items-center gap-1 rounded-full border border-foreground/10 bg-surface/70 p-1"
          >
            {game.innings.map((innings) => {
              const selected = tab === innings.innings
              return (
                <button
                  key={innings.innings}
                  type="button"
                  role="tab"
                  id={`innings-tab-${innings.innings}`}
                  aria-label={`${innings.innings === 1 ? '1st innings' : '2nd innings'}: ${innings.battingTeam}, ${innings.runs} for ${innings.wickets}`}
                  aria-selected={selected}
                  aria-controls={`innings-panel-${innings.innings}`}
                  tabIndex={selected ? 0 : -1}
                  onClick={() => setTab(innings.innings === 1 ? 1 : 2)}
                  onKeyDown={(event) => onTabKeyDown(event, innings.innings === 1 ? 1 : 2)}
                  className={cn(
                    'h-8 rounded-full px-3 text-xs font-semibold transition',
                    selected ? 'bg-primary text-primary-foreground' : 'text-muted hover:text-foreground',
                  )}
                >
                  <span className="sm:hidden">
                    {innings.innings === 1 ? '1st' : '2nd'} · {innings.battingTeamShort} {innings.runs}/{innings.wickets}
                  </span>
                  <span className="hidden sm:inline">
                    {innings.innings === 1 ? '1st innings' : '2nd innings'} · {innings.battingTeam} {innings.runs}/
                    {innings.wickets}
                  </span>
                </button>
              )
            })}
          </div>
        </div>

        {activeInnings && (
          <div
            role="tabpanel"
            id={`innings-panel-${activeInnings.innings}`}
            aria-labelledby={`innings-tab-${activeInnings.innings}`}
            tabIndex={0}
          >
            <InningsBreakdown innings={activeInnings} />
          </div>
        )}

        {!game.hasScorecard && (
          <p className="flex items-start gap-2 rounded-xl border border-foreground/10 bg-background/40 px-3.5 py-3 text-xs leading-relaxed text-muted">
            <History className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden="true" />
            <span>
              Ball-by-ball detail for this game has rolled out of the live archive. The final scores, AI innings
              summaries and highlights are kept for every game — full scorecards and replays are available for
              recent games.
            </span>
          </p>
        )}
      </section>

      {game.playerOfTheMatch && (
        <section aria-labelledby="honours-title" className="flex flex-col gap-3">
          <h2 id="honours-title" className="font-display text-xl font-bold uppercase leading-tight tracking-[0.03em] text-foreground sm:text-2xl">
            Match honours
          </h2>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-2xl border border-primary/40 bg-primary/[0.08] p-4">
              <p className="flex items-center gap-1.5 font-display text-[11px] font-semibold uppercase tracking-[0.18em] text-primary">
                <Trophy className="size-3" aria-hidden="true" /> Player of the match
              </p>
              <p className="mt-1.5 font-display text-lg font-bold leading-tight text-foreground">
                {game.playerOfTheMatch.name}
              </p>
              <p className="text-xs text-muted">{game.playerOfTheMatch.team}</p>
              <p className="mt-2 text-xs leading-relaxed text-foreground/85">{potmLine(game.playerOfTheMatch)}</p>
            </div>
            {game.topScorers[0] && (
              <div className="rounded-2xl border dugout border-foreground/10 p-4">
                <p className="font-display text-[11px] font-semibold uppercase tracking-[0.18em] text-muted">Top scorer</p>
                <p className="mt-1.5 font-display text-lg font-bold leading-tight text-foreground">
                  {game.topScorers[0].name}
                </p>
                <p className="text-xs text-muted">{game.topScorers[0].team}</p>
                <p className="mt-2 text-xs text-foreground/85 tabular">
                  {game.topScorers[0].runs} runs off {game.topScorers[0].balls} balls · SR{' '}
                  {game.topScorers[0].strikeRate.toFixed(2)}
                </p>
                <p className="mt-0.5 text-[11px] text-muted tabular">
                  {game.topScorers[0].fours} fours · {game.topScorers[0].sixes} sixes
                </p>
              </div>
            )}
            {game.topBowlers[0] && (
              <div className="rounded-2xl border dugout border-foreground/10 p-4">
                <p className="font-display text-[11px] font-semibold uppercase tracking-[0.18em] text-muted">Best bowling</p>
                <p className="mt-1.5 font-display text-lg font-bold leading-tight text-foreground">
                  {game.topBowlers[0].name}
                </p>
                <p className="text-xs text-muted">{game.topBowlers[0].team}</p>
                <p className="mt-2 text-xs text-foreground/85 tabular">
                  {game.topBowlers[0].wickets}/{game.topBowlers[0].runs} in {game.topBowlers[0].overs} overs · Econ{' '}
                  {game.topBowlers[0].economy.toFixed(2)}
                </p>
              </div>
            )}
          </div>
        </section>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-foreground/10 pt-4">
        {game.olderGame != null ? (
          <a href={`#/archive/${game.olderGame}`} className={quietButton}>
            <ArrowLeft className="size-4" aria-hidden="true" /> Older · Game {game.olderGame}
          </a>
        ) : (
          <span />
        )}
        {game.newerGame != null ? (
          <a href={`#/archive/${game.newerGame}`} className={quietButton}>
            Newer · Game {game.newerGame} <ArrowRight className="size-4" aria-hidden="true" />
          </a>
        ) : (
          <a href="#/live" className={primaryButton}>
            {liveCycle === gameNumber + 1 ? `Game ${liveCycle} is live` : 'Next game is live'}
            <ArrowRight className="size-4" aria-hidden="true" />
          </a>
        )}
      </div>
    </div>
  )
}
