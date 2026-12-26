import { useEffect, useRef } from 'react'
import { Bell, BellRing, LayoutGrid, LogIn, LogOut, Radio, Users } from 'lucide-react'
import type { LiveInfo, MatchInfo, User } from '../types'
import type { ConnectionStatus } from '../lib/useMatchStream'
import type { Route } from '../lib/useRoute'
import { initials } from '../lib/format'
import { cn } from '../lib/cn'

type HeaderProps = {
  status: ConnectionStatus
  catchUp: boolean
  user: User | null
  authReady: boolean
  alertsSupported: boolean
  alertsEnabled: boolean
  route: Route
  match: MatchInfo | null
  live: LiveInfo | null
  onToggleAlerts: () => void
  onSignIn: () => void
  onSignOut: () => void
}

const navItemBase =
  'inline-flex h-8 items-center gap-1.5 rounded-lg px-3 font-display text-[13px] font-semibold uppercase leading-none tracking-[0.1em] transition'

function statusCopy(status: ConnectionStatus, catchUp: boolean): { label: string; tone: 'live' | 'warn' } {
  if (status === 'live' && catchUp) return { label: 'Catching up…', tone: 'warn' }
  if (status === 'live') return { label: 'Live', tone: 'live' }
  if (status === 'reconnecting') return { label: 'Reconnecting…', tone: 'warn' }
  return { label: 'Connecting…', tone: 'warn' }
}

export function Header({
  status,
  catchUp,
  user,
  authReady,
  alertsSupported,
  alertsEnabled,
  route,
  match,
  live,
  onToggleAlerts,
  onSignIn,
  onSignOut,
}: HeaderProps) {
  const copy = statusCopy(status, catchUp)
  const battingShort = match && live ? (live.battingTeam === match.teamA ? match.teamAShort : match.teamBShort) : null
  const headerRef = useRef<HTMLElement>(null)

  useEffect(() => {
    const el = headerRef.current
    if (!el) return
    const sync = () => {
      document.documentElement.style.setProperty(
        '--app-header-h',
        `${Math.round(el.getBoundingClientRect().height)}px`,
      )
    }
    sync()
    const observer = new ResizeObserver(sync)
    observer.observe(el)
    window.addEventListener('resize', sync)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', sync)
    }
  }, [])

  return (
    <header
      ref={headerRef}
      className="sticky top-0 z-30 border-b border-foreground/10 bg-background/85 backdrop-blur-md"
    >
      <div className="mx-auto flex h-14 w-full max-w-6xl items-center justify-between gap-3 px-4 sm:h-16 sm:px-6">
        <a href="#/" aria-label="Krikbuzz match centre home" className="flex min-w-0 items-center gap-2.5">
          <span
            aria-hidden="true"
            className="grid size-9 shrink-0 place-items-center rounded-[10px] bg-primary font-display text-[24px] font-extrabold leading-none text-primary-foreground shadow-[0_0_20px_rgba(255,212,71,0.3)]"
          >
            K
          </span>
          <span className="leading-none">
            <span className="flex items-center gap-2 font-display text-[22px] font-bold uppercase leading-none tracking-[0.14em] text-foreground">
              Krikbuzz
              <span className="hidden items-center gap-1 rounded-md border border-accent/45 bg-accent/15 px-1.5 py-0.5 text-[10px] font-bold uppercase leading-none tracking-[0.16em] text-accent sm:inline-flex">
                <Radio className="size-2.5" aria-hidden="true" />
                Live
              </span>
            </span>
            <span className="mt-1 hidden font-display text-[11px] font-semibold uppercase leading-none tracking-[0.22em] text-muted sm:block">
              Match centre
            </span>
          </span>
        </a>

        <div className="flex items-center gap-2">
          <span
            role="status"
            aria-live="polite"
            aria-label={`Connection: ${copy.label}`}
            title={`Connection: ${copy.label}`}
            className={cn(
              'inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 font-display text-[11px] font-bold uppercase leading-none tracking-[0.12em]',
              copy.tone === 'live'
                ? 'border-accent/45 bg-accent/15 text-accent'
                : 'border-primary/35 bg-primary/10 text-primary',
            )}
          >
            <span
              aria-hidden="true"
              className={cn('size-1.5 rounded-full', copy.tone === 'live' ? 'bg-accent' : 'animate-pulse bg-primary')}
            />
            <span className="hidden sm:inline">{copy.label}</span>
          </span>

          {alertsSupported && (
            <button
              type="button"
              onClick={onToggleAlerts}
              aria-pressed={alertsEnabled}
              aria-label={alertsEnabled ? 'Turn off match alerts' : 'Enable match alerts'}
              title={
                alertsEnabled
                  ? 'Match alerts on — fours, sixes, wickets and room chat with sound'
                  : 'Alert me with sound for fours, sixes, wickets and room chat'
              }
              className={cn(
                'grid size-9 place-items-center rounded-full border transition',
                alertsEnabled
                  ? 'border-primary/50 bg-primary/15 text-primary'
                  : 'border-foreground/10 bg-surface text-muted hover:border-primary/50 hover:text-foreground',
              )}
            >
              {alertsEnabled ? (
                <BellRing className="size-4" aria-hidden="true" />
              ) : (
                <Bell className="size-4" aria-hidden="true" />
              )}
            </button>
          )}

          {user ? (
            <div className="flex items-center gap-1 sm:gap-1.5">
              <span
                title={user.name}
                className="flex items-center gap-2 rounded-full border border-foreground/10 bg-surface p-1 sm:pr-2.5"
              >
                <span
                  aria-hidden="true"
                  className="grid size-7 shrink-0 place-items-center rounded-full bg-surface-2 text-[11px] font-bold text-primary"
                >
                  {initials(user.name)}
                </span>
                <span className="hidden max-w-24 truncate text-xs font-semibold text-foreground sm:inline sm:max-w-36 sm:text-sm">
                  {user.name}
                </span>
                {user.role === 'admin' && (
                  <span className="hidden rounded bg-primary/15 px-1.5 py-0.5 font-display text-[10px] font-bold uppercase tracking-[0.12em] text-primary sm:inline">
                    Admin
                  </span>
                )}
              </span>
              <button
                type="button"
                onClick={onSignOut}
                aria-label="Sign out"
                title="Sign out"
                className="grid size-9 place-items-center rounded-full border border-foreground/10 bg-surface text-muted transition hover:border-primary/50 hover:text-foreground"
              >
                <LogOut className="size-4" aria-hidden="true" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={onSignIn}
              disabled={!authReady}
              className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl bg-primary px-3.5 text-sm font-bold text-primary-foreground transition hover:brightness-110 active:scale-[0.98] disabled:opacity-60"
            >
              <LogIn className="size-4" aria-hidden="true" />
              Sign in
            </button>
          )}
        </div>
      </div>

      <nav
        aria-label="Primary"
        className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-2 px-4 pb-2.5 sm:px-6"
      >
        <div className="flex items-center gap-1 rounded-xl border border-foreground/10 bg-surface/80 p-1">
          <a
            href="#/"
            aria-current={route.name === 'hub' ? 'page' : undefined}
            className={cn(
              navItemBase,
              route.name === 'hub' ? 'bg-primary text-primary-foreground' : 'text-muted hover:text-foreground',
            )}
          >
            <LayoutGrid className="size-3.5" aria-hidden="true" /> Matches
          </a>
          <a
            href="#/live"
            aria-current={route.name === 'live' ? 'page' : undefined}
            className={cn(
              navItemBase,
              route.name === 'live' ? 'bg-primary text-primary-foreground' : 'text-muted hover:text-foreground',
            )}
          >
            <span
              aria-hidden="true"
              className={cn(
                'size-1.5 rounded-full',
                route.name === 'live' ? 'bg-primary-foreground' : 'animate-pulse bg-accent',
              )}
            />
            Live now
          </a>
          <a
            href="#/party"
            aria-current={route.name === 'party' || route.name === 'room' ? 'page' : undefined}
            className={cn(
              navItemBase,
              route.name === 'party' || route.name === 'room'
                ? 'bg-primary text-primary-foreground'
                : 'text-muted hover:text-foreground',
            )}
          >
            <Users className="size-3.5" aria-hidden="true" /> Watch party
          </a>
        </div>

        {route.name !== 'live' && match && live && (
          <a
            href="#/live"
            className="hidden items-center gap-2 rounded-xl border border-foreground/10 bg-surface/80 px-3 py-1.5 font-display text-[12px] font-semibold uppercase tracking-[0.1em] text-muted transition hover:border-primary/50 hover:text-foreground sm:inline-flex"
          >
            <span aria-hidden="true" className="size-1.5 animate-pulse rounded-full bg-accent" />
            <span className="text-accent">Live</span>
            <span className="tabular">
              Game {live.cycle}
              {battingShort ? ` · ${battingShort}` : ''} {live.runs}/{live.wickets} ({live.overs})
            </span>
          </a>
        )}
      </nav>

      {catchUp && (
        <p
          role="status"
          className="border-t border-primary/25 bg-primary/10 px-4 py-1.5 text-center font-display text-[12px] font-semibold uppercase tracking-[0.1em] text-primary"
        >
          Reconnected — replaying the balls you missed, in order
        </p>
      )}
    </header>
  )
}
