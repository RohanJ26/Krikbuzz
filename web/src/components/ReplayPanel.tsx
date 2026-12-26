import { useEffect, useState } from 'react'
import { Pause, Play, RotateCcw } from 'lucide-react'
import type { ArchiveGameDetail, Ball, MatchInfo } from '../types'
import { ballAriaLabel, ballChipClass, ballChipText, ballHeadline } from '../lib/format'
import { cn } from '../lib/cn'

const chipBase =
  'inline-flex size-8 items-center justify-center rounded-full font-display text-sm font-bold leading-none tabular'

export function ReplayPanel({ match, game }: { match: MatchInfo; game: ArchiveGameDetail }) {
  const balls = game.balls
  const [cursor, setCursor] = useState(0)
  const [playing, setPlaying] = useState(false)

  useEffect(() => {
    if (!playing) return
    if (cursor >= balls.length) {
      setPlaying(false)
      return
    }
    const timer = window.setTimeout(() => setCursor((value) => Math.min(balls.length, value + 1)), 620)
    return () => window.clearTimeout(timer)
  }, [playing, cursor, balls.length])

  if (balls.length === 0) return null

  const current = cursor > 0 ? balls[cursor - 1] : null
  const innings = current?.innings ?? 1
  const over = current?.over ?? 0
  const battingTeam = innings === 1 ? match.teamA : match.teamB
  const overBalls = balls.slice(0, cursor).filter((ball) => ball.innings === innings && ball.over === over)
  const score = current?.score ?? { runs: 0, wickets: 0, legalBalls: 0, overs: '0.0', target: null }
  const finished = cursor >= balls.length

  const toggle = () => {
    if (playing) {
      setPlaying(false)
      return
    }
    if (finished) setCursor(0)
    setPlaying(true)
  }

  const restart = () => {
    setCursor(0)
    setPlaying(true)
  }

  return (
    <section
      aria-labelledby="replay-title"
      className="relative overflow-hidden rounded-2xl border dugout border-foreground/10 p-4 shadow-[inset_0_1px_0_rgba(245,241,227,0.06)] sm:p-5"
    >
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="font-display text-[11px] font-semibold uppercase tracking-[0.2em] text-primary">Replay · ball by ball</p>
          <h2 id="replay-title" className="mt-1 font-display text-xl font-bold uppercase leading-tight tracking-[0.03em] text-foreground sm:text-2xl">
            Relive the game
          </h2>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={restart}
            aria-label="Restart replay from the first ball"
            title="Restart replay"
            className="grid size-9 place-items-center rounded-full border border-line bg-background/50 text-muted transition hover:border-primary/50 hover:text-foreground"
          >
            <RotateCcw className="size-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={toggle}
            aria-label={playing ? 'Pause replay' : finished ? 'Replay again from the start' : 'Play replay'}
            className="inline-flex h-9 items-center gap-1.5 rounded-full bg-primary px-3.5 text-sm font-bold text-primary-foreground transition hover:brightness-110 active:scale-[0.98]"
          >
            {playing ? (
              <Pause className="size-4" aria-hidden="true" />
            ) : (
              <Play className="size-4" aria-hidden="true" />
            )}
            {playing ? 'Pause' : finished ? 'Replay again' : 'Play'}
          </button>
        </div>
      </header>

      <div className="mt-4 grid gap-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
        <div aria-live="off">
          <p className="text-xs font-medium text-muted">
            {current ? (innings === 1 ? '1st innings' : '2nd innings') : 'Start of the match'} ·{' '}
            <span className="text-foreground">{battingTeam}</span> batting
          </p>
          <p className="mt-0.5 flex items-baseline gap-1 font-display">
            <span className="text-4xl font-extrabold leading-none tracking-tight text-primary tabular sm:text-5xl">
              {score.runs}
            </span>
            <span className="text-2xl font-bold leading-none text-muted tabular">/{score.wickets}</span>
          </p>
          <p className="mt-1.5 text-xs text-muted tabular">
            Overs {score.overs} · Ball {cursor} of {balls.length}
            {score.target != null ? ` · Target ${score.target}` : ''}
          </p>
        </div>

        <div className="rounded-xl border border-foreground/10 bg-background/50 px-3 py-2.5">
          <p className="font-display text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">Over {over + 1}</p>
          <ol className="mt-1.5 flex min-h-8 flex-wrap items-center gap-1.5" aria-label="Deliveries shown in this over">
            {overBalls.map((ball) => (
              <li key={ball.seq} aria-label={ballAriaLabel(ball)} className={cn(chipBase, ballChipClass(ball))}>
                <span aria-hidden="true">{ballChipText(ball)}</span>
              </li>
            ))}
            {overBalls.length === 0 && (
              <li className="text-xs text-muted">
                {finished ? 'Match complete' : 'Press play to start this over'}
              </li>
            )}
          </ol>
        </div>
      </div>

      <label className="mt-4 block">
        <span className="sr-only">Replay timeline — drag to jump to any delivery</span>
        <input
          type="range"
          min={0}
          max={balls.length}
          step={1}
          value={cursor}
          onChange={(event) => {
            setPlaying(false)
            setCursor(Number(event.target.value))
          }}
          className="h-1.5 w-full cursor-pointer accent-primary"
        />
      </label>

      <div className="mt-3 min-h-[4.75rem] rounded-xl border border-foreground/10 bg-background/50 px-3.5 py-3" aria-live="polite">
        {current ? (
          <>
            <p className="text-sm font-semibold text-foreground">{ballHeadline(current)}</p>
            <p className="mt-1 text-sm leading-relaxed text-muted text-pretty">
              {current.commentary ??
                `${current.bowler} to ${current.batter}, ${current.label}. Score ${current.score.runs}/${current.score.wickets} after ${current.score.overs} overs.`}
            </p>
          </>
        ) : (
          <p className="text-sm text-muted">
            Both innings, delivery by delivery. Press play or drag the timeline to jump anywhere in the game.
          </p>
        )}
      </div>

      {finished && (
        <p className="mt-3 rounded-xl border border-accent/30 bg-accent/10 px-3.5 py-2.5 text-sm font-semibold text-accent">
          Final: {game.result ?? 'Match complete'}
        </p>
      )}
    </section>
  )
}
