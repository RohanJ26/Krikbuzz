import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { ArrowRight, Clock, Link2, Loader2, Lock, Plus, RefreshCw, ShieldCheck, UserCheck, Users } from 'lucide-react'
import type { RoomSummary } from '../types'
import { ApiError, api } from '../lib/api'
import { useAuth } from '../lib/auth'
import { formatDateTime, initials } from '../lib/format'
import { cn } from '../lib/cn'

const steps = [
  {
    icon: Plus,
    title: 'Start a room',
    body: 'Name it, open it, and share the private link with the friends you want to watch with.',
  },
  {
    icon: UserCheck,
    title: 'You approve every entry',
    body: 'Anyone with the link can ask to join, but they wait outside until you accept them.',
  },
  {
    icon: Lock,
    title: 'Watch and chat together',
    body: 'Admitted friends get the live score, match pulse charts and a private room chat nobody else can read.',
  },
]

function RoomCard({ room }: { room: RoomSummary }) {
  const hosted = room.role === 'host'
  return (
    <li>
      <a
        href={`#/room/${room.code}`}
        className="group flex flex-wrap items-center gap-3 rounded-2xl border border-foreground/10 bg-background/40 p-4 transition hover:border-primary/50 hover:bg-surface-2/60"
      >
        <span
          aria-hidden="true"
          className="grid size-10 shrink-0 place-items-center rounded-xl bg-surface-2 font-display text-xs font-bold text-primary"
        >
          {initials(room.name)}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-foreground">{room.name}</p>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-muted">
            <span className="inline-flex items-center gap-1">
              <Users className="size-3" aria-hidden="true" />
              {room.memberCount} in the room
            </span>
            <span aria-hidden="true" className="text-line">
              ·
            </span>
            <span>{hosted ? 'You host' : `Hosted by ${room.hostName}`}</span>
            {room.createdAt && (
              <>
                <span aria-hidden="true" className="text-line">
                  ·
                </span>
                <span className="inline-flex items-center gap-1">
                  <Clock className="size-3" aria-hidden="true" />
                  {formatDateTime(room.createdAt)}
                </span>
              </>
            )}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {hosted && room.pendingRequests > 0 && (
            <span className="rounded-full border border-primary/40 bg-primary/15 px-2.5 py-1 text-[11px] font-bold text-primary">
              {room.pendingRequests} waiting
            </span>
          )}
          <span
            className={cn(
              'rounded-full border px-2.5 py-1 font-display text-[10px] font-bold uppercase tracking-[0.14em]',
              hosted ? 'border-primary/30 bg-primary/10 text-primary' : 'border-line bg-surface-2/70 text-muted',
            )}
          >
            {hosted ? 'Host' : 'Guest'}
          </span>
          <ArrowRight
            className="size-4 text-muted transition group-hover:translate-x-0.5 group-hover:text-primary"
            aria-hidden="true"
          />
        </div>
      </a>
    </li>
  )
}

export function PartyHub({ onRequireAuth }: { onRequireAuth: () => void }) {
  const { user, ready } = useAuth()
  const [rooms, setRooms] = useState<RoomSummary[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [creating, setCreating] = useState(false)
  const [createError, setCreateError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setLoadError(null)
    try {
      const res = await api.listRooms()
      setRooms(res.rooms ?? [])
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setRooms([])
      } else {
        setLoadError(err instanceof ApiError ? err.message : 'Could not load your watch parties.')
      }
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!ready) return
    if (!user) {
      setRooms([])
      setLoading(false)
      return
    }
    void load()
  }, [ready, user, load])

  const create = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (creating) return
    setCreating(true)
    setCreateError(null)
    try {
      const res = await api.createRoom({ name: name.trim() || undefined })
      window.location.hash = `#/room/${res.room.code}`
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 401) {
          onRequireAuth()
          setCreateError('Sign in again to start a watch party.')
        } else {
          setCreateError(err.message)
        }
      } else {
        setCreateError('Could not create the room. Check your connection and try again.')
      }
    } finally {
      setCreating(false)
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-4">
      <section className="flex flex-col gap-1.5">
        <p className="font-display text-[11px] font-semibold uppercase tracking-[0.2em] text-primary">Watch party</p>
        <h1 className="font-display text-2xl font-extrabold tracking-tight text-foreground text-balance sm:text-3xl">
          Cricket is better with your people
        </h1>
        <p className="max-w-2xl text-sm leading-relaxed text-muted text-pretty">
          Open a private room, share the link with friends, and admit them one by one. Everyone inside gets the same
          live match, the match pulse charts and a room chat that random fans can never see.
        </p>
      </section>

      <section
        aria-labelledby="start-party-title"
        className="relative overflow-hidden rounded-3xl border dugout border-foreground/10 p-5 shadow-[inset_0_1px_0_rgba(245,241,227,0.06)] sm:p-6"
      >
        <div
          aria-hidden="true"
          className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-primary/70 to-transparent"
        />
        <p className="flex items-center gap-1.5 font-display text-[11px] font-semibold uppercase tracking-[0.2em] text-primary">
          <ShieldCheck className="size-3" aria-hidden="true" /> Invite only
        </p>
        <h2 id="start-party-title" className="mt-1 font-display text-2xl font-bold uppercase leading-tight tracking-[0.04em] text-foreground">
          Start a new watch party
        </h2>

        {!ready ? (
          <div className="mt-4 h-11 animate-pulse rounded-xl bg-surface-2" aria-hidden="true" />
        ) : user ? (
          <form onSubmit={create} className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-end">
            <label className="flex min-w-0 flex-1 flex-col gap-1.5 text-xs font-semibold text-muted">
              Room name
              <input
                type="text"
                value={name}
                maxLength={60}
                onChange={(event) => {
                  setName(event.target.value)
                  if (createError) setCreateError(null)
                }}
                placeholder="Sunday watch party"
                className="h-11 w-full rounded-xl border border-line bg-background/70 px-3.5 text-sm text-foreground placeholder:text-muted/70 transition focus:border-primary/70 focus:outline-none"
              />
            </label>
            <button
              type="submit"
              disabled={creating}
              className="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-primary px-4 font-display text-sm font-bold text-primary-foreground transition hover:brightness-110 active:scale-[0.99] disabled:opacity-60"
            >
              {creating ? (
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              ) : (
                <Plus className="size-4" aria-hidden="true" />
              )}
              Create watch party
            </button>
          </form>
        ) : (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-dashed border-line px-4 py-3.5">
            <p className="text-sm text-muted">Sign in to start a watch party and approve who comes in.</p>
            <button
              type="button"
              onClick={onRequireAuth}
              className="inline-flex h-10 items-center rounded-xl bg-primary px-4 text-sm font-bold text-primary-foreground transition hover:brightness-110"
            >
              Sign in to start
            </button>
          </div>
        )}
        {createError && (
          <p role="alert" className="mt-2 rounded-lg border border-primary/40 bg-primary/10 px-3 py-2 text-sm text-primary">
            {createError}
          </p>
        )}
        <p className="mt-3 flex items-center gap-1.5 text-xs text-muted">
          <Link2 className="size-3.5 shrink-0" aria-hidden="true" />
          You&apos;ll get a private link right away. Nobody enters without your approval.
        </p>
      </section>

      {user && (
        <section
          aria-labelledby="your-parties-title"
          className="rounded-2xl border dugout border-foreground/10 shadow-[inset_0_1px_0_rgba(245,241,227,0.06)]"
        >
          <header className="flex flex-wrap items-end justify-between gap-3 px-4 pt-4 sm:px-5 sm:pt-5">
            <div>
              <p className="flex items-center gap-1.5 font-display text-[11px] font-semibold uppercase tracking-[0.2em] text-muted">
                <Users className="size-3" aria-hidden="true" /> Your rooms
              </p>
              <h2 id="your-parties-title" className="mt-1 font-display text-xl font-bold uppercase leading-tight tracking-[0.03em] text-foreground sm:text-2xl">
                Watch parties you&apos;re in
              </h2>
            </div>
            <button
              type="button"
              onClick={() => void load()}
              className="inline-flex h-8 items-center gap-1.5 rounded-full border border-line bg-background/50 px-3 text-xs font-semibold text-muted transition hover:border-primary/50 hover:text-foreground"
            >
              <RefreshCw className={cn('size-3.5', loading && 'animate-spin')} aria-hidden="true" /> Refresh
            </button>
          </header>

          <div className="px-4 pb-4 pt-3 sm:px-5 sm:pb-5">
            {loading && rooms.length === 0 && (
              <div className="flex flex-col gap-2" aria-hidden="true">
                {[0, 1].map((index) => (
                  <div key={index} className="h-18 animate-pulse rounded-2xl border border-foreground/10 bg-background/40" />
                ))}
              </div>
            )}

            {!loading && loadError && (
              <div className="rounded-xl border border-primary/40 bg-primary/10 px-4 py-4 text-center">
                <p className="text-sm font-semibold text-foreground">Could not load your watch parties</p>
                <p className="mt-1 text-sm text-muted">{loadError}</p>
                <button
                  type="button"
                  onClick={() => void load()}
                  className="mt-3 inline-flex h-9 items-center gap-1.5 rounded-full bg-primary px-3.5 text-sm font-bold text-primary-foreground transition hover:brightness-110"
                >
                  <RefreshCw className="size-3.5" aria-hidden="true" /> Retry
                </button>
              </div>
            )}

            {!loading && !loadError && rooms.length === 0 && (
              <div className="rounded-xl border border-dashed border-line px-4 py-7 text-center">
                <p className="font-display text-sm font-semibold text-foreground">No rooms yet</p>
                <p className="mt-1 text-sm text-muted">
                  Create the first one above, or open a link a friend shared with you to request an invite.
                </p>
              </div>
            )}

            {rooms.length > 0 && (
              <ul className="flex flex-col gap-2">
                {rooms.map((room) => (
                  <RoomCard key={room.code} room={room} />
                ))}
              </ul>
            )}
          </div>
        </section>
      )}

      <section
        aria-labelledby="how-parties-title"
        className="rounded-2xl border dugout border-foreground/10 p-4 shadow-[inset_0_1px_0_rgba(245,241,227,0.06)] sm:p-5"
      >
        <p className="font-display text-[11px] font-semibold uppercase tracking-[0.2em] text-muted">How it works</p>
        <h2 id="how-parties-title" className="mt-1 font-display text-xl font-bold uppercase leading-tight tracking-[0.03em] text-foreground sm:text-2xl">
          A private stand for your friends
        </h2>
        <ol className="mt-3 grid gap-3 sm:grid-cols-3">
          {steps.map((step, index) => (
            <li key={step.title} className="rounded-2xl border border-foreground/10 bg-background/40 p-3.5">
              <div className="flex items-center gap-2">
                <span className="grid size-7 place-items-center rounded-lg bg-primary/15 text-primary">
                  <step.icon className="size-3.5" aria-hidden="true" />
                </span>
                <span className="font-display text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">Step {index + 1}</span>
              </div>
              <p className="mt-2 text-sm font-semibold text-foreground">{step.title}</p>
              <p className="mt-1 text-xs leading-relaxed text-muted">{step.body}</p>
            </li>
          ))}
        </ol>
      </section>
    </div>
  )
}
