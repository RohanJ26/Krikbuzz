import { ChevronRight, RefreshCw } from 'lucide-react'
import type { LiveRole, PlayerRole, SquadPlayer } from '../types'
import { useSquads } from '../lib/useMatchData'
import { initials } from '../lib/format'
import { cn } from '../lib/cn'

const LIVE_TAG: Record<LiveRole, string> = {
  striker: 'On strike',
  nonStriker: 'Non-striker',
  bowler: 'Bowling',
}

const LIVE_TAG_CLASS: Record<LiveRole, string> = {
  striker: 'border-accent/35 bg-accent/10 text-accent',
  nonStriker: 'border-line bg-surface-2 text-muted',
  bowler: 'border-primary/35 bg-primary/10 text-primary',
}

function PlayerRow({
  player,
  onSelect,
}: {
  player: SquadPlayer
  onSelect: (name: string) => void
}) {
  const role: PlayerRole = player.role
  const primary =
    role === 'Batter'
      ? player.matches > 0
        ? `${player.runs} run${player.runs === 1 ? '' : 's'}`
        : 'Yet to bat'
      : player.matches > 0
        ? `${player.wickets} wkt${player.wickets === 1 ? '' : 's'}`
        : 'Yet to bowl'
  const secondary =
    role === 'Batter'
      ? player.ballsFaced > 0
        ? `SR ${player.strikeRate.toFixed(1)} · ${player.ballsFaced} balls`
        : '—'
      : player.ballsBowled > 0
        ? `Econ ${player.economy.toFixed(2)} · ${player.overs} ov`
        : '—'

  return (
    <li>
      <button
        type="button"
        onClick={() => onSelect(player.name)}
        aria-label={`${player.name}, ${player.role}, view tournament stats`}
        className="group flex w-full items-center gap-3 px-3 py-2.5 text-left transition hover:bg-surface-2/50 active:bg-surface-2/70 sm:px-4"
      >
        <span
          aria-hidden="true"
          className="grid size-9 shrink-0 place-items-center rounded-full bg-surface-2 text-[11px] font-bold text-primary"
        >
          {initials(player.name)}
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="truncate text-sm font-semibold text-foreground">{player.name}</span>
            {player.liveRole && (
              <span
                className={cn(
                  'inline-flex shrink-0 items-center gap-1 rounded-full border px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider',
                  LIVE_TAG_CLASS[player.liveRole],
                )}
              >
                {player.liveRole === 'bowler' && (
                  <span aria-hidden="true" className="size-1.5 animate-pulse rounded-full bg-primary" />
                )}
                {LIVE_TAG[player.liveRole]}
              </span>
            )}
          </span>
          <span className="block text-[11px] text-muted">{player.role}</span>
        </span>
        <span className="shrink-0 text-right">
          <span className="block font-display text-sm font-bold text-foreground tabular">{primary}</span>
          <span className="block text-[11px] text-muted tabular">{secondary}</span>
        </span>
        <ChevronRight
          className="size-4 shrink-0 text-muted transition group-hover:translate-x-0.5 group-hover:text-primary"
          aria-hidden="true"
        />
      </button>
    </li>
  )
}

function SquadsSkeleton() {
  return (
    <div className="animate-pulse space-y-3" aria-hidden="true">
      {[0, 1].map((index) => (
        <div key={index} className="rounded-2xl border dugout border-foreground/10 p-4">
          <div className="h-5 w-40 rounded bg-surface-2" />
          <div className="mt-4 space-y-3">
            {[0, 1, 2, 3].map((row) => (
              <div key={row} className="flex items-center gap-3">
                <div className="size-9 rounded-full bg-surface-2" />
                <div className="h-4 flex-1 rounded bg-surface-2/60" />
                <div className="h-4 w-16 rounded bg-surface-2/70" />
              </div>
            ))}
          </div>
        </div>
      ))}
      <span className="sr-only">Loading the squads…</span>
    </div>
  )
}

export function SquadsPanel({
  matchId,
  refreshKey,
  onSelectPlayer,
}: {
  matchId: string
  refreshKey: string | null
  onSelectPlayer: (name: string) => void
}) {
  const { data, loading, error, retry } = useSquads(matchId, refreshKey)

  return (
    <div className="flex flex-col gap-3">
      <header>
        <p className="font-display text-[11px] font-semibold uppercase tracking-[0.2em] text-primary">Squads</p>
        <h2 className="mt-1 font-display text-xl font-bold uppercase leading-tight tracking-[0.03em] text-foreground sm:text-2xl">
          Playing squads &amp; tournament form
        </h2>
        <p className="mt-0.5 text-xs leading-relaxed text-muted">
          Tap a player to open their full tournament profile. Numbers cover the games still holding ball-by-ball
          data{data ? ` — ${data.gamesCovered} game${data.gamesCovered === 1 ? '' : 's'}` : ''}.
        </p>
      </header>

      {loading && !data && <SquadsSkeleton />}

      {error && !data && (
        <div className="rounded-2xl border border-primary/40 bg-primary/10 px-4 py-5 text-center">
          <p className="text-sm font-semibold text-foreground">Could not load the squads</p>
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

      {data?.teams.map((team) => (
        <section
          key={team.name}
          aria-labelledby={`squad-${team.short}`}
          className="overflow-hidden rounded-2xl border dugout border-foreground/10"
        >
          <header className="flex items-center justify-between gap-3 border-b border-foreground/10 bg-surface-2/30 px-3 py-3 sm:px-4">
            <div className="flex min-w-0 items-center gap-2.5">
              <span
                aria-hidden="true"
                className="grid size-9 shrink-0 place-items-center rounded-xl bg-primary/15 font-display text-xs font-extrabold tracking-wide text-primary"
              >
                {team.short}
              </span>
              <h3 id={`squad-${team.short}`} className="truncate font-display text-base font-semibold text-foreground">
                {team.name}
              </h3>
            </div>
            <span className="shrink-0 text-[11px] text-muted">{team.players.length} players</span>
          </header>
          <ul className="divide-y divide-line/40">
            {team.players.map((player) => (
              <PlayerRow key={player.name} player={player} onSelect={onSelectPlayer} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}
