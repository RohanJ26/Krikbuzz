import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { ArrowRight, MessageSquareText, Settings2, X } from 'lucide-react'
import type { Ball, LiveInfo, MatchInfo, Scorecard } from '../types'
import type { MatchStream } from '../lib/useMatchStream'
import type { RoomAlertEvent } from '../lib/useRoomWatch'
import type { PictureInPictureController } from '../lib/usePictureInPicture'
import { ballAriaLabel, ballChipClass, ballChipText } from '../lib/format'
import { batterFigures, bowlerFigures, currentInningsBalls } from '../lib/liveSummary'
import { cn } from '../lib/cn'

type WidgetPrefKey = 'balls' | 'batters' | 'rates'
type WidgetPrefs = Record<WidgetPrefKey, boolean>

const PREFS_KEY = 'krikbuzz.scorePill'
const DEFAULT_PREFS: WidgetPrefs = { balls: true, batters: true, rates: true }

function readPrefs(): WidgetPrefs {
  try {
    const raw = JSON.parse(window.localStorage.getItem(PREFS_KEY) ?? 'null') as Partial<WidgetPrefs> | null
    if (raw && typeof raw === 'object') {
      return { balls: raw.balls !== false, batters: raw.batters !== false, rates: raw.rates !== false }
    }
  } catch {
    // Fall back to defaults when storage is unavailable.
  }
  return DEFAULT_PREFS
}

function WidgetIconButton({
  label,
  onClick,
  active,
  children,
}: {
  label: string
  onClick: () => void
  active?: boolean
  children: ReactNode
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        'grid size-8 shrink-0 place-items-center rounded-full border transition active:scale-95',
        active
          ? 'border-primary/60 bg-primary/15 text-primary'
          : 'border-line bg-background/50 text-muted hover:border-primary/50 hover:text-foreground',
      )}
    >
      {children}
    </button>
  )
}

function WidgetSettings({
  prefs,
  onChange,
}: {
  prefs: WidgetPrefs
  onChange: (key: WidgetPrefKey, value: boolean) => void
}) {
  const items: Array<{ key: WidgetPrefKey; label: string; hint: string }> = [
    { key: 'balls', label: 'This over', hint: 'Ball-by-ball chips' },
    { key: 'batters', label: 'Batters & bowler', hint: 'Runs, balls, overs and wickets' },
    { key: 'rates', label: 'Chase equation', hint: 'CRR, RRR and runs needed' },
  ]
  return (
    <div className="mt-2.5 rounded-xl border border-foreground/10 bg-background/40 p-1.5">
      <p className="px-1.5 pb-1 pt-1 font-display text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">
        Customise widget
      </p>
      <div className="flex flex-col">
        {items.map((item) => (
          <button
            key={item.key}
            type="button"
            role="switch"
            aria-checked={prefs[item.key]}
            onClick={() => onChange(item.key, !prefs[item.key])}
            className="flex items-center justify-between gap-2 rounded-lg px-1.5 py-1.5 text-left transition hover:bg-surface-2/60"
          >
            <span className="min-w-0">
              <span className="block text-xs font-semibold text-foreground">{item.label}</span>
              <span className="block text-[10px] text-muted">{item.hint}</span>
            </span>
            <span
              aria-hidden="true"
              className={cn(
                'relative h-4 w-7 shrink-0 rounded-full transition',
                prefs[item.key] ? 'bg-primary' : 'bg-line',
              )}
            >
              <span
                className={cn(
                  'absolute top-0.5 size-3 rounded-full bg-background transition-all',
                  prefs[item.key] ? 'left-3.5' : 'left-0.5',
                )}
              />
            </span>
          </button>
        ))}
      </div>
    </div>
  )
}

function BatterStat({
  name,
  runs,
  balls,
  strikeRate,
  onStrike,
}: {
  name: string
  runs: number
  balls: number
  strikeRate: number
  onStrike?: boolean
}) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="flex min-w-0 items-center gap-1 text-xs">
        <span className="truncate font-semibold text-foreground">{name}</span>
        {onStrike && (
          <span aria-hidden="true" className="font-display font-bold text-primary">
            *
          </span>
        )}
      </span>
      <span className="shrink-0 text-right text-[11px] tabular">
        <span className="font-display text-sm font-bold text-foreground">{runs}</span>
        <span className="text-muted"> ({balls})</span>
        <span className="ml-1.5 text-[10px] text-muted">SR {strikeRate.toFixed(1)}</span>
      </span>
    </div>
  )
}

function WidgetBody({
  match,
  live,
  balls,
  scorecard,
  prefs,
  banner,
}: {
  match: MatchInfo
  live: LiveInfo
  balls: Ball[]
  scorecard: Scorecard | null
  prefs: WidgetPrefs
  banner: RoomAlertEvent | null
}) {
  const inningsBalls = currentInningsBalls(balls, live)
  const deliveries = inningsBalls.filter((ball) => ball.over === live.over)
  const batsShort = live.battingTeam === match.teamA ? match.teamAShort : match.teamBShort
  const runsNeeded = live.target != null ? live.target - live.runs : null
  const ballsLeft = Math.max(0, match.oversPerInnings * 6 - live.legalBalls)
  const scoreKey = `${live.cycle}-${live.innings}-${live.runs}-${live.wickets}-${live.legalBalls}`
  const striker = batterFigures(scorecard, inningsBalls, live.striker)
  const partner = batterFigures(scorecard, inningsBalls, live.nonStriker)
  const bowler = bowlerFigures(scorecard, inningsBalls, live.bowler)

  return (
    <>
      <p className="flex items-center gap-1.5 font-display text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">
        <span className="inline-flex items-center gap-1 text-accent">
          <span aria-hidden="true" className="size-1.5 animate-pulse rounded-full bg-accent" />
          Live
        </span>
        <span aria-hidden="true">·</span>
        <span className="truncate">
          Game {live.cycle} · {live.innings === 1 ? '1st inns' : '2nd inns'}
        </span>
      </p>

      <div className="mt-1.5 flex items-end justify-between gap-3 rounded-xl border border-foreground/10 bg-surface/80 px-2.5 py-2">
        <div className="min-w-0">
          <p className="flex items-baseline gap-1.5 font-display">
            <span className="grid size-6 shrink-0 place-items-center self-center rounded-md bg-primary text-[10px] font-extrabold tracking-wide text-primary-foreground">
              {batsShort}
            </span>
            <span
              key={scoreKey}
              className="animate-score-pop text-3xl font-extrabold leading-none text-foreground tabular"
            >
              {live.runs}
              <span className="text-primary">/{live.wickets}</span>
            </span>
            <span className="text-[11px] font-semibold text-muted tabular">
              ({live.overs}/{match.oversPerInnings})
            </span>
          </p>
        </div>
        {prefs.rates && (
          <div className="shrink-0 text-right text-[11px] leading-snug text-muted tabular">
            {runsNeeded != null && live.target != null ? (
              runsNeeded <= 0 ? (
                <span className="font-bold text-accent">Target chased</span>
              ) : (
                <>
                  <span className="block">
                    Need <span className="font-bold text-foreground">{runsNeeded}</span> off {ballsLeft}
                  </span>
                  <span className="block text-[10px]">
                    RRR{' '}
                    <span className="font-semibold text-foreground">
                      {live.requiredRate != null ? live.requiredRate.toFixed(2) : '—'}
                    </span>
                    <span aria-hidden="true"> · </span>
                    Target {live.target}
                  </span>
                </>
              )
            ) : (
              <>
                <span className="block">
                  CRR <span className="font-bold text-foreground">{live.runRate.toFixed(2)}</span>
                </span>
                <span className="block text-[10px]">Target to set</span>
              </>
            )}
          </div>
        )}
      </div>

      {prefs.balls && (
        <ol className="mt-2 flex flex-wrap items-center gap-1" aria-label="Deliveries in the current over">
          <li className="mr-1 font-display text-[11px] font-semibold uppercase tracking-[0.12em] text-muted">
            Over {live.over + 1}
          </li>
          {deliveries.map((ball) => (
            <li
              key={ball.seq}
              aria-label={ballAriaLabel(ball)}
              title={`${ball.label} · ${ball.batter} vs ${ball.bowler}`}
              className={cn(
                'inline-flex h-6 min-w-6 items-center justify-center rounded-full px-1.5 font-display text-[11px] font-bold tabular',
                ballChipClass(ball),
              )}
            >
              <span aria-hidden="true">{ballChipText(ball)}</span>
            </li>
          ))}
          {deliveries.length === 0 && <li className="text-[11px] text-muted">New over starting…</li>}
        </ol>
      )}

      {prefs.batters && (
        <div className="mt-2 flex flex-col gap-1.5 rounded-xl border border-foreground/10 bg-background/40 p-2">
          <BatterStat
            name={live.striker}
            runs={striker.runs}
            balls={striker.balls}
            strikeRate={striker.strikeRate}
            onStrike
          />
          <BatterStat
            name={live.nonStriker}
            runs={partner.runs}
            balls={partner.balls}
            strikeRate={partner.strikeRate}
          />
          <div className="mt-0.5 flex items-center justify-between gap-2 border-t border-foreground/10 pt-1.5 text-[11px]">
            <span className="flex min-w-0 items-center gap-1.5 text-muted">
              <span className="font-display text-[11px] font-semibold uppercase tracking-[0.12em]">Bowling</span>
              <span className="truncate font-semibold text-foreground">{live.bowler}</span>
            </span>
            <span className="shrink-0 text-right tabular">
              <span className="font-display text-sm font-bold text-foreground">
                {bowler.wickets}/{bowler.runs}
              </span>
              <span className="text-muted"> ({bowler.overs})</span>
              <span className="ml-1.5 text-[10px] text-muted">Econ {bowler.economy.toFixed(2)}</span>
            </span>
          </div>
        </div>
      )}

      {banner && (
        <div
          role="status"
          className="mt-2 flex items-start gap-1.5 rounded-lg border border-primary/30 bg-primary/10 px-2 py-1.5 text-[11px] leading-snug text-foreground"
        >
          <MessageSquareText className="mt-0.5 size-3 shrink-0 text-primary" aria-hidden="true" />
          <span className="min-w-0">
            <span className="font-semibold">{banner.message.userName}:</span>{' '}
            <span className="text-foreground/85">{banner.message.text}</span>
          </span>
        </div>
      )}
    </>
  )
}

export function ScorePipHost({
  stream,
  pip,
  onOpenMatch,
  roomAlert,
}: {
  stream: MatchStream
  pip: PictureInPictureController
  onOpenMatch: () => void
  roomAlert: RoomAlertEvent | null
}) {
  const { match, live, balls, scorecard } = stream
  const [prefs, setPrefs] = useState<WidgetPrefs>(readPrefs)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [banner, setBanner] = useState<RoomAlertEvent | null>(null)

  useEffect(() => {
    if (!roomAlert) return
    setBanner(roomAlert)
    const timer = window.setTimeout(() => {
      setBanner((current) => (current?.key === roomAlert.key ? null : current))
    }, 7000)
    return () => window.clearTimeout(timer)
  }, [roomAlert])

  const changePref = useCallback((key: WidgetPrefKey, value: boolean) => {
    setPrefs((previous) => {
      const next = { ...previous, [key]: value }
      try {
        window.localStorage.setItem(PREFS_KEY, JSON.stringify(next))
      } catch {
        // Ignore storage errors; the preference still applies for this session.
      }
      return next
    })
  }, [])

  if (!pip.container || !pip.active || !match || !live) return null

  return createPortal(
    <div className="flex h-dvh w-full flex-col bg-background p-3 text-foreground">
      <div className="flex shrink-0 items-center justify-between gap-2">
        <span className="flex min-w-0 items-center gap-1.5 font-display text-[11px] font-semibold uppercase tracking-[0.16em] text-primary">
          <span
            aria-hidden="true"
            className="grid size-5 shrink-0 place-items-center rounded-md bg-primary font-display text-[11px] font-extrabold text-primary-foreground"
          >
            K
          </span>
          <span className="truncate">Krikbuzz · Live score</span>
        </span>
        <div className="flex shrink-0 items-center gap-1">
          <WidgetIconButton
            label={settingsOpen ? 'Hide widget settings' : 'Customise widget'}
            active={settingsOpen}
            onClick={() => setSettingsOpen((value) => !value)}
          >
            <Settings2 className="size-3.5" aria-hidden="true" />
          </WidgetIconButton>
          <WidgetIconButton label="Open match centre" onClick={onOpenMatch}>
            <ArrowRight className="size-3.5" aria-hidden="true" />
          </WidgetIconButton>
          <WidgetIconButton label="Close Picture-in-Picture score" onClick={pip.close}>
            <X className="size-3.5" aria-hidden="true" />
          </WidgetIconButton>
        </div>
      </div>
      <div className="scroll-slim mt-2 min-h-0 flex-1 overflow-y-auto pr-0.5">
        <WidgetBody
          match={match}
          live={live}
          balls={balls}
          scorecard={scorecard}
          prefs={prefs}
          banner={banner}
        />
        {settingsOpen && <WidgetSettings prefs={prefs} onChange={changePref} />}
      </div>
    </div>,
    pip.container,
  )
}
