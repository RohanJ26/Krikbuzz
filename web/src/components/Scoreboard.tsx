import { ChevronRight, MapPin, Trophy } from 'lucide-react'
import type { Ball, LiveInfo, MatchInfo, Scorecard } from '../types'
import { ballAriaLabel, ballChipClass, ballChipText } from '../lib/format'
import {
  batterFigures,
  bowlerFigures,
  currentInningsBalls,
  lastWicket,
  partnership,
  type BatterFigures,
  type BowlerFigures,
} from '../lib/liveSummary'
import { cn } from '../lib/cn'
import { useMatchMoment } from '../lib/useMatchMoment'
import { MomentPopup } from './MomentPopup'

type ScoreboardProps = {
  match: MatchInfo
  live: LiveInfo
  balls: Ball[]
  scorecard?: Scorecard | null
  onSelectPlayer?: (name: string) => void
}

const chipBase =
  'relative z-10 inline-flex size-9 items-center justify-center rounded-full font-display text-base font-bold leading-none tabular sm:size-10 sm:text-lg'

function PlayerName({
  name,
  onStrike,
  onSelectPlayer,
}: {
  name: string
  onStrike?: boolean
  onSelectPlayer?: (name: string) => void
}) {
  const label = (
    <span className="flex min-w-0 items-baseline gap-1">
      <span className="truncate font-semibold text-foreground group-hover:text-primary">{name}</span>
      {onStrike && (
        <>
          <span aria-hidden="true" className="shrink-0 font-display text-lg font-bold leading-none text-primary">
            *
          </span>
          <span className="sr-only">on strike</span>
        </>
      )}
    </span>
  )
  if (!onSelectPlayer || !name) return label
  return (
    <button
      type="button"
      onClick={() => onSelectPlayer(name)}
      aria-label={`View ${name} tournament stats`}
      title={`${name} · view tournament stats`}
      className="group inline-flex max-w-full items-center gap-1 text-left transition hover:text-primary"
    >
      {label}
      <ChevronRight
        className="size-3.5 shrink-0 text-muted transition group-hover:translate-x-0.5 group-hover:text-primary"
        aria-hidden="true"
      />
    </button>
  )
}

function BatterRow({
  name,
  figures,
  onStrike,
  onSelectPlayer,
}: {
  name: string
  figures: BatterFigures
  onStrike?: boolean
  onSelectPlayer?: (name: string) => void
}) {
  return (
    <tr className="border-t border-foreground/10">
      <th scope="row" className="max-w-0 py-2 pl-3.5 pr-2 text-left text-[13px] font-medium sm:pl-4">
        <PlayerName name={name} onStrike={onStrike} onSelectPlayer={onSelectPlayer} />
      </th>
      <td className="px-1.5 py-2 text-right font-display text-base font-bold text-foreground tabular">
        {figures.runs}
      </td>
      <td className="px-1.5 py-2 text-right text-muted tabular">{figures.balls}</td>
      <td className="hidden px-1.5 py-2 text-right text-muted tabular sm:table-cell">{figures.fours}</td>
      <td className="hidden px-1.5 py-2 text-right text-muted tabular sm:table-cell">{figures.sixes}</td>
      <td className="py-2 pl-1.5 pr-3.5 text-right text-muted tabular sm:pr-4">
        {figures.strikeRate.toFixed(1)}
      </td>
    </tr>
  )
}

function BowlerRow({
  name,
  figures,
  onSelectPlayer,
}: {
  name: string
  figures: BowlerFigures
  onSelectPlayer?: (name: string) => void
}) {
  return (
    <tr className="border-t border-foreground/10">
      <th scope="row" className="max-w-0 py-2 pl-3.5 pr-2 text-left text-[13px] font-medium sm:pl-4">
        <PlayerName name={name} onSelectPlayer={onSelectPlayer} />
      </th>
      <td className="px-1.5 py-2 text-right text-foreground tabular">{figures.overs}</td>
      <td className="px-1.5 py-2 text-right text-muted tabular">{figures.runs}</td>
      <td
        className={cn(
          'px-1.5 py-2 text-right font-display text-base font-bold tabular',
          figures.wickets > 0 ? 'text-primary' : 'text-foreground',
        )}
      >
        {figures.wickets}
      </td>
      <td className="py-2 pl-1.5 pr-3.5 text-right text-muted tabular sm:pr-4">
        {figures.economy.toFixed(2)}
      </td>
    </tr>
  )
}

const statHead =
  'px-1.5 py-2 text-right font-display text-[11px] font-semibold uppercase tracking-[0.14em] text-muted'
const sectionHead = 'font-display text-[12px] font-bold uppercase tracking-[0.18em] text-primary'

export function Scoreboard({ match, live, balls, scorecard, onSelectPlayer }: ScoreboardProps) {
  const inningsBalls = currentInningsBalls(balls, live)
  const overDeliveries = inningsBalls.filter((ball) => ball.over === live.over)
  const legalThisOver = overDeliveries.filter((ball) => ball.legal).length
  const emptySlots = Math.max(0, 6 - legalThisOver)
  const overRuns = overDeliveries.reduce((sum, ball) => sum + ball.totalRuns, 0)
  const scoreKey = `${live.cycle}-${live.innings}-${live.runs}-${live.wickets}-${live.legalBalls}`
  const inningsLabel = live.innings === 1 ? '1st innings' : '2nd innings'
  const runsNeeded = live.target != null ? live.target - live.runs : null
  const ballsLeft = match.oversPerInnings * 6 - live.legalBalls
  const battingShort = live.battingTeam === match.teamA ? match.teamAShort : match.teamBShort

  const striker = batterFigures(scorecard, inningsBalls, live.striker)
  const partner = batterFigures(scorecard, inningsBalls, live.nonStriker)
  const bowler = bowlerFigures(scorecard, inningsBalls, live.bowler)
  const pair = partnership(inningsBalls)
  const wicket = lastWicket(inningsBalls)
  const moment = useMatchMoment(balls)

  return (
    <section
      aria-labelledby="scoreboard-title"
      className="relative overflow-hidden rounded-3xl border border-primary/30 bg-surface shadow-[0_24px_60px_rgba(0,0,0,0.35)]"
    >
      <div aria-hidden="true" className="stadium-hero pointer-events-none absolute inset-x-0 top-0 h-[430px]" />
      <div aria-hidden="true" className="stadium-shade pointer-events-none absolute inset-x-0 top-0 h-[430px]" />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-primary/80 to-transparent"
      />
      <div className="relative p-5 sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="font-display text-[12px] font-semibold uppercase tracking-[0.2em] text-primary">
              {inningsLabel} · Game {live.cycle}
            </p>
            <h1
              id="scoreboard-title"
              className="mt-1 font-display text-2xl font-bold uppercase leading-tight tracking-[0.02em] text-foreground sm:text-3xl"
            >
              {match.teamA} <span className="text-muted">vs</span> {match.teamB}
            </h1>
            <p className="mt-1 flex items-center gap-1.5 text-xs text-muted">
              <MapPin className="size-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">{match.venue}</span>
              <span aria-hidden="true">·</span>
              <span className="shrink-0">{match.oversPerInnings} overs</span>
            </p>
          </div>
          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-accent/50 bg-accent/15 px-2.5 py-1 font-display text-[12px] font-bold uppercase leading-none tracking-[0.16em] text-accent">
            <span aria-hidden="true" className="size-1.5 animate-pulse rounded-full bg-accent" />
            Live
          </span>
        </div>

        <div className="mt-5 flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
          <div className="min-w-0">
            <p className="flex items-center gap-2 text-sm font-medium text-muted">
              <span
                aria-hidden="true"
                className="grid size-7 shrink-0 place-items-center rounded-full bg-gradient-to-br from-primary to-accent font-display text-[11px] font-extrabold leading-none tracking-wide text-primary-foreground"
              >
                {battingShort}
              </span>
              <span>
                <span className="font-semibold text-foreground">{live.battingTeam}</span> batting
              </span>
            </p>
            <div key={scoreKey} className="mt-1 flex animate-score-pop items-baseline gap-1 font-display">
              <span className="text-[72px] font-extrabold leading-[0.8] tracking-[-0.02em] text-foreground tabular [text-shadow:0_6px_30px_rgba(0,0,0,0.5)] sm:text-[92px]">
                {live.runs}
              </span>
              <span className="led-glow text-[44px] font-extrabold leading-none text-primary tabular sm:text-[56px]">
                /{live.wickets}
              </span>
            </div>
          </div>

          <div className="flex items-end gap-2 sm:gap-3">
            <div className="text-right">
              <p className="font-display text-[11px] font-semibold uppercase tracking-[0.18em] text-muted">Overs</p>
              <p className="font-display text-4xl font-bold leading-none text-foreground tabular">
                {live.overs}
                <span className="text-lg text-muted">/{match.oversPerInnings}</span>
              </p>
              <p className="mt-1 font-display text-[13px] font-semibold uppercase leading-none tracking-[0.12em] text-primary tabular">
                CRR {live.runRate.toFixed(2)}
              </p>
            </div>
            {live.target != null && (
              <div className="flex flex-col gap-1.5">
                <div className="rounded-lg border border-foreground/10 bg-background/55 px-3 py-1.5 text-right">
                  <p className="font-display text-[10px] font-semibold uppercase tracking-[0.16em] text-muted">
                    Target
                  </p>
                  <p className="font-display text-xl font-bold leading-none text-foreground tabular">{live.target}</p>
                </div>
                <div className="rounded-lg border border-primary/40 bg-primary/10 px-3 py-1.5 text-right">
                  <p className="font-display text-[10px] font-semibold uppercase tracking-[0.16em] text-primary">
                    RRR
                  </p>
                  <p className="font-display text-xl font-bold leading-none text-primary tabular">
                    {live.requiredRate != null ? live.requiredRate.toFixed(2) : '—'}
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>

        <p className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-foreground/10 bg-background/50 px-2.5 py-1 text-xs text-muted tabular">
          Extras <span className="font-display text-sm font-bold text-foreground">{live.extras}</span>
        </p>

        {runsNeeded != null && live.target != null && (
          <p className="mt-3 flex flex-wrap items-baseline gap-x-1.5 rounded-xl border border-primary/35 bg-background/60 px-3.5 py-2.5 text-sm text-muted">
            {runsNeeded <= 0 ? (
              <span className="font-display text-base font-bold uppercase tracking-[0.04em] text-accent">
                Target chased — {live.battingTeam} are home.
              </span>
            ) : (
              <>
                <span className="font-display text-base font-bold uppercase tracking-[0.04em] text-foreground">
                  {live.battingTeam}
                </span>{' '}
                need <span className="font-display text-xl font-bold text-primary tabular">{runsNeeded}</span> off{' '}
                <span className="font-display text-xl font-bold text-foreground tabular">{Math.max(0, ballsLeft)}</span>{' '}
                balls to beat <span className="font-display text-xl font-bold text-foreground tabular">{live.target}</span>
              </>
            )}
          </p>
        )}

        <div className="mt-4 rounded-2xl border border-foreground/10 bg-background/45 p-3.5 sm:p-4">
          <div className="flex items-baseline justify-between gap-2">
            <p className="font-display text-sm font-bold uppercase tracking-[0.16em] text-foreground">
              Over {live.over + 1}
              {overDeliveries.length > 0 && (
                <span className="ml-2 font-semibold text-muted">
                  {overRuns} {overRuns === 1 ? 'run' : 'runs'}
                </span>
              )}
            </p>
            <p className="truncate font-display text-[12px] font-semibold uppercase tracking-[0.12em] text-muted">
              Bowling · <span className="text-foreground">{live.bowler}</span>
            </p>
          </div>
          <div className="relative mt-3">
            <span
              aria-hidden="true"
              className="absolute inset-x-4 top-1/2 h-0.5 -translate-y-1/2 rounded-full bg-gradient-to-r from-transparent via-line to-transparent"
            />
            <ol className="relative flex flex-wrap items-center gap-2" aria-label="Deliveries in this over">
              {overDeliveries.map((ball) => (
                <li
                  key={ball.seq}
                  aria-label={ballAriaLabel(ball)}
                  title={`${ball.label} · ${ball.batter} vs ${ball.bowler}`}
                  className={cn(chipBase, ballChipClass(ball))}
                >
                  <span aria-hidden="true">{ballChipText(ball)}</span>
                </li>
              ))}
              {Array.from({ length: emptySlots }).map((_, index) => (
                <li
                  key={`empty-${index}`}
                  aria-hidden="true"
                  className={cn(chipBase, 'border border-dashed border-primary/45 bg-surface text-primary/60')}
                >
                  ·
                </li>
              ))}
              {overDeliveries.length === 0 && emptySlots === 0 && (
                <li className="text-xs text-muted">Waiting for the next delivery…</li>
              )}
            </ol>
          </div>
        </div>

        <div className="mt-4 overflow-hidden rounded-2xl border border-foreground/10 bg-background/45">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-foreground/10 px-3.5 py-2.5 sm:px-4">
            <p className={sectionHead}>Batting</p>
            <p className="text-[11px] text-muted tabular">
              Partnership <span className="font-display text-sm font-bold text-foreground">{pair.runs}</span> ({pair.balls})
            </p>
          </div>
          <table className="w-full border-collapse text-left text-[13px]">
            <caption className="sr-only">
              Batters at the crease for {live.battingTeam}: runs, balls faced, boundaries and strike rate
            </caption>
            <thead>
              <tr>
                <th
                  scope="col"
                  className="w-full py-2 pl-3.5 pr-2 text-left font-display text-[11px] font-semibold uppercase tracking-[0.14em] text-muted sm:pl-4"
                >
                  Batter
                </th>
                <th scope="col" className={statHead}>
                  R
                </th>
                <th scope="col" className={statHead}>
                  B
                </th>
                <th scope="col" className={cn(statHead, 'hidden sm:table-cell')}>
                  4s
                </th>
                <th scope="col" className={cn(statHead, 'hidden sm:table-cell')}>
                  6s
                </th>
                <th
                  scope="col"
                  className="py-2 pl-1.5 pr-3.5 text-right font-display text-[11px] font-semibold uppercase tracking-[0.14em] text-muted sm:pr-4"
                >
                  SR
                </th>
              </tr>
            </thead>
            <tbody>
              <BatterRow name={live.striker} figures={striker} onStrike onSelectPlayer={onSelectPlayer} />
              <BatterRow name={live.nonStriker} figures={partner} onSelectPlayer={onSelectPlayer} />
            </tbody>
          </table>

          <div className="flex items-center justify-between border-t border-foreground/10 px-3.5 pt-2.5 sm:px-4">
            <p className={sectionHead}>Bowling</p>
          </div>
          <table className="w-full border-collapse text-left text-[13px]">
            <caption className="sr-only">
              Bowler {live.bowler}: overs, runs conceded, wickets and economy
            </caption>
            <thead>
              <tr>
                <th
                  scope="col"
                  className="w-full py-2 pl-3.5 pr-2 text-left font-display text-[11px] font-semibold uppercase tracking-[0.14em] text-muted sm:pl-4"
                >
                  Bowler
                </th>
                <th scope="col" className={statHead}>
                  O
                </th>
                <th scope="col" className={statHead}>
                  R
                </th>
                <th scope="col" className={statHead}>
                  W
                </th>
                <th
                  scope="col"
                  className="py-2 pl-1.5 pr-3.5 text-right font-display text-[11px] font-semibold uppercase tracking-[0.14em] text-muted sm:pr-4"
                >
                  Econ
                </th>
              </tr>
            </thead>
            <tbody>
              <BowlerRow name={live.bowler} figures={bowler} onSelectPlayer={onSelectPlayer} />
            </tbody>
          </table>

          {wicket && (
            <p className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 border-t border-foreground/10 px-3.5 py-2.5 text-[11px] text-muted sm:px-4">
              <span className="font-display text-[11px] font-bold uppercase tracking-[0.16em] text-muted">
                Last wicket
              </span>
              <span className="font-medium text-foreground/90">
                {wicket.batter} {wicket.description}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-semibold text-foreground tabular">{wicket.score}</span>
              <span className="tabular">({wicket.overs} ov)</span>
            </p>
          )}
        </div>
        {onSelectPlayer && (
          <p className="mt-2 text-[11px] text-muted">Tap a batter or bowler to see their tournament stats.</p>
        )}

        {live.lastResult && (
          <p className="mt-4 flex items-start gap-2 border-t border-foreground/10 pt-3 text-xs text-muted">
            <Trophy className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden="true" />
            <span>
              <span className="font-semibold text-foreground/80">Previous game:</span> {live.lastResult}
            </span>
          </p>
        )}
      </div>
      <MomentPopup moment={moment} />
    </section>
  )
}
