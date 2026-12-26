import { useId } from 'react'
import { Activity, TrendingUp } from 'lucide-react'
import type { MatchProgress, ProgressComparison, ProgressInnings, ProgressPoint } from '../types'
import { teamNick } from '../lib/format'

const CHART_W = 360
const CHART_H = 172
const PAD = { left: 32, right: 12, top: 14, bottom: 24 }
const INNER_W = CHART_W - PAD.left - PAD.right
const INNER_H = CHART_H - PAD.top - PAD.bottom

const FIRST_COLOR = 'var(--color-primary)'
const SECOND_COLOR = 'var(--color-accent)'
const MUTED_COLOR = 'var(--color-muted)'
const GRID_COLOR = 'var(--color-line)'

function niceAxis(maxValue: number, targetTicks = 4): { max: number; ticks: number[] } {
  if (!Number.isFinite(maxValue) || maxValue <= 0) return { max: 1, ticks: [0, 1] }
  const rawStep = maxValue / targetTicks
  const magnitude = Math.pow(10, Math.floor(Math.log10(rawStep)))
  const candidates = [1, 2, 2.5, 5, 10].map((m) => m * magnitude)
  const step = candidates.find((c) => c >= rawStep) ?? 10 * magnitude
  const max = Math.max(step, Math.ceil(maxValue / step) * step)
  const ticks: number[] = []
  const count = Math.round(max / step)
  for (let i = 0; i <= count; i += 1) ticks.push(Math.round(i * step * 100) / 100)
  return { max, ticks }
}

function oversLabel(balls: number): string {
  return `${Math.floor(balls / 6)}.${balls % 6}`
}

function buildPath(points: Array<{ x: number; y: number }>): string {
  return points.map((point, index) => `${index === 0 ? 'M' : 'L'}${point.x.toFixed(1)} ${point.y.toFixed(1)}`).join(' ')
}

function Axes({
  maxOvers,
  x,
  y,
  yTicks,
  yFormat = (value: number) => String(value),
  titleId,
  label,
}: {
  maxOvers: number
  x: (overs: number) => number
  y: (value: number) => number
  yTicks: number[]
  yFormat?: (value: number) => string
  titleId: string
  label: string
}) {
  const overTicks = Array.from({ length: maxOvers + 1 }, (_, index) => index)
  return (
    <>
      <title id={titleId}>{label}</title>
      {yTicks.map((tick) => (
        <g key={`y-${tick}`}>
          <line
            x1={PAD.left}
            x2={CHART_W - PAD.right}
            y1={y(tick)}
            y2={y(tick)}
            stroke={GRID_COLOR}
            strokeWidth={1}
            strokeDasharray={tick === 0 ? undefined : '2 3'}
            opacity={tick === 0 ? 0.9 : 0.55}
          />
          <text
            x={PAD.left - 6}
            y={y(tick) + 3.5}
            textAnchor="end"
            fontSize={9}
            fill={MUTED_COLOR}
          >
            {yFormat(tick)}
          </text>
        </g>
      ))}
      {overTicks.map((over) => (
        <text
          key={`x-${over}`}
          x={x(over)}
          y={CHART_H - 6}
          textAnchor="middle"
          fontSize={9}
          fill={MUTED_COLOR}
        >
          {over}
        </text>
      ))}
    </>
  )
}

function WormChart({
  progress,
  first,
  second,
  titleId,
}: {
  progress: MatchProgress
  first: ProgressInnings | undefined
  second: ProgressInnings | undefined
  titleId: string
}) {
  const maxOvers = progress.oversPerInnings
  const totalBalls = Math.max(1, progress.totalBalls)
  const runs = [
    ...(first?.points ?? []).map((point) => point.runs),
    ...(second?.points ?? []).map((point) => point.runs),
    progress.target ?? 0,
    10,
  ]
  const axis = niceAxis(Math.max(...runs), 4)
  const xBalls = (legalBalls: number) => PAD.left + Math.min(1, legalBalls / totalBalls) * INNER_W
  const xOvers = (overs: number) => PAD.left + (overs / maxOvers) * INNER_W
  const y = (value: number) => PAD.top + INNER_H - (Math.min(value, axis.max) / axis.max) * INNER_H
  const toPoints = (innings: ProgressInnings | undefined) =>
    (innings?.points ?? []).map((point: ProgressPoint) => ({ x: xBalls(point.legalBalls), y: y(point.runs) }))

  const firstPoints = toPoints(first)
  const secondPoints = toPoints(second)
  const label = progress.comparison
    ? `Score worm. ${progress.comparison.secondRuns} for ${progress.comparison.secondWickets} in the second innings against ${progress.comparison.firstRuns} for ${progress.comparison.firstWickets} in the first innings after ${oversLabel(progress.comparison.atBalls)} overs.`
    : `Score worm. ${first ? `${first.battingTeam} are ${first.runs} for ${first.wickets} after ${first.overs} overs.` : 'Waiting for the first ball.'}`

  return (
    <svg
      viewBox={`0 0 ${CHART_W} ${CHART_H}`}
      className="mt-2 h-auto w-full"
      role="img"
      aria-labelledby={titleId}
    >
      <Axes
        maxOvers={maxOvers}
        x={xOvers}
        y={y}
        yTicks={axis.ticks}
        titleId={titleId}
        label={label}
      />
      {progress.target != null && (
        <g>
          <line
            x1={PAD.left}
            x2={CHART_W - PAD.right}
            y1={y(progress.target)}
            y2={y(progress.target)}
            stroke={MUTED_COLOR}
            strokeWidth={1}
            strokeDasharray="5 4"
            opacity={0.7}
          />
          <text
            x={CHART_W - PAD.right - 2}
            y={y(progress.target) - 4}
            textAnchor="end"
            fontSize={8.5}
            fill={MUTED_COLOR}
          >
            Target {progress.target}
          </text>
        </g>
      )}
      {firstPoints.length > 0 && (
        <path
          d={buildPath(firstPoints)}
          fill="none"
          stroke={FIRST_COLOR}
          strokeWidth={2.4}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
      {secondPoints.length > 0 && (
        <path
          d={buildPath(secondPoints)}
          fill="none"
          stroke={SECOND_COLOR}
          strokeWidth={2.4}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
      {firstPoints.length > 1 && (
        <circle
          cx={firstPoints[firstPoints.length - 1].x}
          cy={firstPoints[firstPoints.length - 1].y}
          r={3}
          fill={FIRST_COLOR}
        />
      )}
      {secondPoints.length > 1 && (
        <circle
          cx={secondPoints[secondPoints.length - 1].x}
          cy={secondPoints[secondPoints.length - 1].y}
          r={3.5}
          fill={SECOND_COLOR}
        />
      )}
    </svg>
  )
}

function ratePoints(
  innings: ProgressInnings | undefined,
  totalBalls: number,
  target: number | null,
  kind: 'crr' | 'rrr',
): Array<{ legalBalls: number; value: number }> {
  if (!innings) return []
  const points: Array<{ legalBalls: number; value: number }> = []
  for (const point of innings.points) {
    if (point.legalBalls <= 0) continue
    let value = (point.runs * 6) / point.legalBalls
    if (kind === 'rrr') {
      const ballsLeft = totalBalls - point.legalBalls
      if (target == null || ballsLeft <= 0) continue
      value = Math.max(0, ((target - point.runs) * 6) / ballsLeft)
    }
    points.push({ legalBalls: point.legalBalls, value })
  }
  return points
}

function RunRateChart({
  progress,
  first,
  second,
  titleId,
}: {
  progress: MatchProgress
  first: ProgressInnings | undefined
  second: ProgressInnings | undefined
  titleId: string
}) {
  const maxOvers = progress.oversPerInnings
  const totalBalls = Math.max(1, progress.totalBalls)
  const target = progress.target
  const firstRates = ratePoints(first, totalBalls, target, 'crr')
  const secondRates = ratePoints(second, totalBalls, target, 'crr')
  const requiredRates = ratePoints(second, totalBalls, target, 'rrr')
  const values = [...firstRates, ...secondRates, ...requiredRates].map((point) => point.value)
  const axis = niceAxis(Math.max(6, ...values), 4)
  const xBalls = (legalBalls: number) => PAD.left + Math.min(1, legalBalls / totalBalls) * INNER_W
  const xOvers = (overs: number) => PAD.left + (overs / maxOvers) * INNER_W
  const y = (value: number) => PAD.top + INNER_H - (Math.min(value, axis.max) / axis.max) * INNER_H
  const toPath = (points: Array<{ legalBalls: number; value: number }>) =>
    buildPath(points.map((point) => ({ x: xBalls(point.legalBalls), y: y(point.value) })))
  const current = progress.innings.find((innings) => innings.innings === progress.currentInnings)
  const currentRate = current?.runRate ?? 0

  const label =
    target != null && current?.innings === 2
      ? `Run rate graph. Current run rate ${currentRate.toFixed(2)} per over, required rate ${requiredRates.length > 0 ? requiredRates[requiredRates.length - 1].value.toFixed(2) : 'not available'} per over chasing ${target}.`
      : `Run rate graph. Current run rate ${currentRate.toFixed(2)} per over.`

  return (
    <svg
      viewBox={`0 0 ${CHART_W} ${CHART_H}`}
      className="mt-2 h-auto w-full"
      role="img"
      aria-labelledby={titleId}
    >
      <Axes
        maxOvers={maxOvers}
        x={xOvers}
        y={y}
        yTicks={axis.ticks}
        yFormat={(value) => value.toFixed(0)}
        titleId={titleId}
        label={label}
      />
      {firstRates.length > 0 && (
        <path
          d={toPath(firstRates)}
          fill="none"
          stroke={FIRST_COLOR}
          strokeWidth={2.2}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
      {secondRates.length > 0 && (
        <path
          d={toPath(secondRates)}
          fill="none"
          stroke={SECOND_COLOR}
          strokeWidth={2.2}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
      {requiredRates.length > 1 && (
        <path
          d={toPath(requiredRates)}
          fill="none"
          stroke={SECOND_COLOR}
          strokeWidth={1.6}
          strokeDasharray="4 3"
          opacity={0.7}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
    </svg>
  )
}

function comparisonCopy(comparison: ProgressComparison): string {
  const stage = `${oversLabel(comparison.atBalls)} overs`
  if (comparison.diff === 0) return `Level with the 1st innings at ${stage}`
  if (comparison.diff > 0) return `Ahead by ${comparison.diff} at ${stage}`
  return `Behind by ${Math.abs(comparison.diff)} at ${stage}`
}

export function LiveStats({ progress }: { progress: MatchProgress }) {
  const baseId = useId()
  const first = progress.innings.find((innings) => innings.innings === 1)
  const second = progress.innings.find((innings) => innings.innings === 2)
  const current =
    progress.innings.find((innings) => innings.innings === progress.currentInnings) ??
    progress.innings[progress.innings.length - 1]
  const comparison = progress.comparison
  const ballsBowled = progress.innings.reduce((sum, innings) => sum + Math.max(0, innings.points.length - 1), 0)

  let requiredRate: number | null = null
  let runsNeeded: number | null = null
  if (current && progress.target != null && current.innings === 2) {
    const ballsLeft = progress.totalBalls - current.legalBalls
    runsNeeded = progress.target - current.runs
    if (runsNeeded > 0 && ballsLeft > 0) requiredRate = (runsNeeded * 6) / ballsLeft
  }
  const projected =
    current && current.innings === 1 && current.legalBalls > 0
      ? Math.round(current.runRate * progress.oversPerInnings)
      : null

  return (
    <section
      aria-labelledby={`${baseId}-title`}
      className="rounded-3xl border dugout border-foreground/10 p-5 shadow-[inset_0_1px_0_rgba(245,241,227,0.06)] sm:p-6"
    >
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="flex items-center gap-1.5 font-display text-[11px] font-semibold uppercase tracking-[0.2em] text-primary">
            <Activity className="size-3" aria-hidden="true" /> Live analytics
          </p>
          <h2
            id={`${baseId}-title`}
            className="mt-1 font-display text-2xl font-bold uppercase leading-tight tracking-[0.03em] text-foreground"
          >
            Match pulse
          </h2>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {current && (
            <span className="rounded-full border border-line bg-background/50 px-2.5 py-1 text-[11px] font-semibold text-muted">
              CRR <span className="font-display font-bold text-foreground tabular">{current.runRate.toFixed(2)}</span>
            </span>
          )}
          {requiredRate != null && (
            <span className="rounded-full border border-primary/30 bg-primary/10 px-2.5 py-1 text-[11px] font-semibold text-primary">
              RRR <span className="font-display font-bold tabular">{requiredRate.toFixed(2)}</span>
            </span>
          )}
          {projected != null && (
            <span className="rounded-full border border-accent/30 bg-accent/10 px-2.5 py-1 text-[11px] font-semibold text-accent">
              Projected <span className="font-display font-bold tabular">{projected}</span>
            </span>
          )}
          {comparison && (
            <span
              className={
                comparison.diff >= 0
                  ? 'rounded-full border border-accent/30 bg-accent/10 px-2.5 py-1 text-[11px] font-semibold text-accent'
                  : 'rounded-full border border-primary/30 bg-primary/10 px-2.5 py-1 text-[11px] font-semibold text-primary'
              }
            >
              {comparison.diff > 0 && '+'}
              {comparison.diff === 0 ? 'Level' : comparison.diff}
            </span>
          )}
        </div>
      </header>

      {comparison && (
        <p className="mt-3 rounded-xl border border-foreground/10 bg-background/40 px-3.5 py-2 text-sm text-muted">
          <span className="font-semibold text-foreground">{comparisonCopy(comparison)}</span> — 1st innings was{' '}
          <span className="font-semibold text-foreground tabular">
            {comparison.firstRuns}/{comparison.firstWickets}
          </span>{' '}
          at the same stage.
        </p>
      )}

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <figure className="min-w-0 rounded-2xl border border-foreground/10 bg-background/45 p-3.5">
          <figcaption>
            <p className="flex items-center gap-1.5 font-display text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">
              <TrendingUp className="size-3" aria-hidden="true" /> Score worm
            </p>
            <p className="text-sm font-semibold text-foreground">
              {second ? '2nd innings vs 1st innings' : '1st innings building'}
            </p>
          </figcaption>
          <WormChart progress={progress} first={first} second={second} titleId={`${baseId}-worm`} />
          <ul className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted">
            {first && (
              <li className="inline-flex items-center gap-1.5">
                <span aria-hidden="true" className="size-2 rounded-sm bg-accent" />
                1st · {teamNick(first.battingTeam)}
              </li>
            )}
            {second && (
              <li className="inline-flex items-center gap-1.5">
                <span aria-hidden="true" className="size-2 rounded-sm bg-primary" />
                2nd · {teamNick(second.battingTeam)}
              </li>
            )}
            {progress.target != null && (
              <li className="inline-flex items-center gap-1.5">
                <span aria-hidden="true" className="h-0.5 w-3 border-t border-dashed border-muted" />
                Target
              </li>
            )}
          </ul>
        </figure>

        <figure className="min-w-0 rounded-2xl border border-foreground/10 bg-background/45 p-3.5">
          <figcaption>
            <p className="flex items-center gap-1.5 font-display text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">
              <Activity className="size-3" aria-hidden="true" /> Run rates
            </p>
            <p className="text-sm font-semibold text-foreground">Per over through the innings</p>
          </figcaption>
          <RunRateChart progress={progress} first={first} second={second} titleId={`${baseId}-rate`} />
          <ul className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted">
            {first && (
              <li className="inline-flex items-center gap-1.5">
                <span aria-hidden="true" className="size-2 rounded-sm bg-accent" />
                CRR · 1st
              </li>
            )}
            {second && (
              <li className="inline-flex items-center gap-1.5">
                <span aria-hidden="true" className="size-2 rounded-sm bg-primary" />
                CRR · 2nd
              </li>
            )}
            {progress.target != null && (
              <li className="inline-flex items-center gap-1.5">
                <span aria-hidden="true" className="h-0.5 w-3 border-t border-dashed border-primary/70" />
                Required rate
              </li>
            )}
          </ul>
        </figure>
      </div>

      {ballsBowled === 0 && (
        <p className="mt-3 text-xs text-muted">The first delivery will start both charts moving.</p>
      )}

      <table className="sr-only">
        <caption>Innings comparison for game {progress.cycle}</caption>
        <thead>
          <tr>
            <th scope="col">Innings</th>
            <th scope="col">Score</th>
            <th scope="col">Overs</th>
            <th scope="col">Run rate</th>
          </tr>
        </thead>
        <tbody>
          {progress.innings.map((innings) => (
            <tr key={innings.innings}>
              <th scope="row">
                {innings.innings === 1 ? '1st innings' : '2nd innings'} — {innings.battingTeam}
              </th>
              <td>
                {innings.runs}/{innings.wickets}
              </td>
              <td>{innings.overs}</td>
              <td>{innings.runRate.toFixed(2)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}
