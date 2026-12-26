import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import {
  ArrowLeft,
  Check,
  Clock,
  Copy,
  Link2,
  Loader2,
  Lock,
  LogOut,
  Radio,
  RefreshCw,
  ShieldCheck,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react'
import type { RoomJoinRequest, RoomMember } from '../types'
import type { MatchStream } from '../lib/useMatchStream'
import { useRoom } from '../lib/useRoom'
import { useAuth } from '../lib/auth'
import { api } from '../lib/api'
import { formatTime, initials } from '../lib/format'
import { cn } from '../lib/cn'
import { BallFeed } from './BallFeed'
import { LiveStats } from './LiveStats'
import { Panel } from './Panel'
import { PlayerStatsDialog } from './PlayerStatsDialog'
import { RoomChat } from './RoomChat'
import { Scoreboard } from './Scoreboard'
import { clearWatchedRoom, writeWatchedRoom } from '../lib/watchRoom'

const primaryButton =
  'inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-primary px-4 text-sm font-bold text-primary-foreground transition hover:brightness-110 disabled:opacity-60'
const quietButton =
  'inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-line bg-surface px-4 text-sm font-semibold text-muted transition hover:border-primary/50 hover:text-foreground'
const quietLink =
  'inline-flex h-9 items-center gap-1.5 rounded-full border border-line bg-surface px-3.5 text-sm font-semibold text-muted transition hover:border-primary/50 hover:text-foreground'

function RoomSkeleton() {
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-4" aria-hidden="true">
      <div className="animate-pulse rounded-3xl border dugout border-foreground/10 p-5 sm:p-6">
        <div className="space-y-3">
          <div className="h-2.5 w-32 rounded bg-surface-2" />
          <div className="h-7 w-64 max-w-full rounded bg-surface-2" />
          <div className="h-3 w-52 rounded bg-surface-2/70" />
        </div>
        <div className="mt-5 h-10 w-60 max-w-full rounded-xl bg-surface-2/70" />
      </div>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_370px]">
        <div className="h-64 animate-pulse rounded-3xl border dugout border-foreground/10" />
        <div className="h-64 animate-pulse rounded-3xl border dugout border-foreground/10" />
      </div>
      <span className="sr-only">Loading the watch party…</span>
    </div>
  )
}

function ScoreSkeleton() {
  return (
    <div className="animate-pulse rounded-3xl border dugout border-foreground/10 p-5 sm:p-6" aria-hidden="true">
      <div className="h-2.5 w-32 rounded bg-surface-2" />
      <div className="mt-3 h-5 w-56 max-w-full rounded bg-surface-2" />
      <div className="mt-5 h-14 w-40 rounded-xl bg-surface-2" />
      <div className="mt-4 h-20 rounded-2xl bg-background/60" />
    </div>
  )
}

function RoomNotice({
  eyebrow,
  title,
  body,
  icon,
  children,
}: {
  eyebrow: string
  title: string
  body: string
  icon?: ReactNode
  children?: ReactNode
}) {
  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <a href="#/live" className={quietLink}>
          <ArrowLeft className="size-3.5" aria-hidden="true" /> Live match
        </a>
        <a href="#/party" className={quietLink}>
          <Users className="size-3.5" aria-hidden="true" /> Your watch parties
        </a>
      </div>
      <section className="relative overflow-hidden rounded-3xl border dugout border-foreground/10 p-6 text-center shadow-[inset_0_1px_0_rgba(245,241,227,0.06)] sm:p-8">
        <div
          aria-hidden="true"
          className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-primary/70 to-transparent"
        />
        {icon && (
          <span
            aria-hidden="true"
            className="mx-auto grid size-12 place-items-center rounded-2xl border border-primary/30 bg-primary/10 text-primary"
          >
            {icon}
          </span>
        )}
        <p className="mt-4 font-display text-[11px] font-semibold uppercase tracking-[0.2em] text-primary">{eyebrow}</p>
        <h1 className="mt-1 font-display text-2xl font-bold uppercase leading-tight tracking-[0.03em] text-foreground text-balance sm:text-3xl">
          {title}
        </h1>
        <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-muted text-pretty">{body}</p>
        {children && <div className="mt-5 flex flex-wrap items-center justify-center gap-2">{children}</div>}
      </section>
    </div>
  )
}

function JoinRequestsPanel({
  requests,
  pendingId,
  onDecide,
}: {
  requests: RoomJoinRequest[]
  pendingId: number | null
  onDecide: (request: RoomJoinRequest, action: 'approve' | 'decline') => void
}) {
  return (
    <Panel
      id="join-requests"
      eyebrow="The door"
      title="Join requests"
      icon={<UserCheck className="size-4 text-primary" aria-hidden="true" />}
      action={
        <span
          className={cn(
            'rounded-full border px-2.5 py-1 text-[11px] font-bold tabular',
            requests.length > 0
              ? 'border-primary/40 bg-primary/15 text-primary'
              : 'border-line bg-background/50 text-muted',
          )}
        >
          {requests.length} waiting
        </span>
      }
      bodyClassName="px-4 pb-4 pt-2 sm:px-5 sm:pb-5"
    >
      {requests.length === 0 ? (
        <p className="rounded-xl border border-dashed border-line px-3.5 py-4 text-sm leading-relaxed text-muted">
          Nobody is waiting right now. Share the invite link — every request to join lands here for your approval.
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {requests.map((request) => {
            const busy = pendingId === request.id
            return (
              <li
                key={request.id}
                className="flex flex-wrap items-center gap-3 rounded-2xl border border-foreground/10 bg-background/45 p-3"
              >
                <span
                  aria-hidden="true"
                  className="grid size-9 shrink-0 place-items-center rounded-full bg-surface-2 text-[11px] font-bold text-primary"
                >
                  {initials(request.name)}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-foreground">{request.name}</p>
                  <p className="text-[11px] text-muted">
                    wants in{request.createdAt ? ` · ${formatTime(request.createdAt)}` : ''}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onDecide(request, 'approve')}
                    className="inline-flex h-8 items-center gap-1 rounded-lg bg-accent px-2.5 text-xs font-bold text-accent-foreground transition hover:brightness-110 disabled:opacity-60"
                  >
                    {busy ? (
                      <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <Check className="size-3.5" aria-hidden="true" />
                    )}
                    Admit
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onDecide(request, 'decline')}
                    aria-label={`Decline ${request.name}`}
                    className="inline-flex h-8 items-center gap-1 rounded-lg border border-line px-2.5 text-xs font-semibold text-muted transition hover:border-primary/50 hover:text-foreground disabled:opacity-60"
                  >
                    <X className="size-3.5" aria-hidden="true" />
                    Decline
                  </button>
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </Panel>
  )
}

function MembersPanel({
  members,
  onlineSet,
  currentUserId,
  isHost,
  onRemove,
}: {
  members: RoomMember[]
  onlineSet: Set<string>
  currentUserId: string
  isHost: boolean
  onRemove: (member: RoomMember) => void
}) {
  return (
    <Panel
      id="room-members"
      eyebrow="Who's here"
      title="Room members"
      icon={<Users className="size-4 text-primary" aria-hidden="true" />}
      action={
        <span className="rounded-full border border-line bg-background/50 px-2.5 py-1 text-[11px] font-semibold text-muted tabular">
          {onlineSet.size} online
        </span>
      }
      bodyClassName="px-4 pb-4 pt-2 sm:px-5 sm:pb-5"
    >
      <ul className="flex flex-col gap-1">
        {members.map((member) => {
          const online = onlineSet.has(member.userId)
          const canRemove = isHost && member.role !== 'host' && member.userId !== currentUserId
          return (
            <li key={member.userId} className="flex items-center gap-2.5 rounded-xl px-1 py-1.5">
              <span className="relative shrink-0">
                <span
                  aria-hidden="true"
                  className="grid size-8 place-items-center rounded-full bg-surface-2 text-[11px] font-bold text-primary"
                >
                  {initials(member.name)}
                </span>
                <span
                  aria-hidden="true"
                  className={cn(
                    'absolute -bottom-0.5 -right-0.5 size-2.5 rounded-full border-2 border-surface',
                    online ? 'bg-accent' : 'bg-muted/50',
                  )}
                />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5">
                  <span className="truncate text-sm font-medium text-foreground">
                    {member.userId === currentUserId ? `${member.name} (you)` : member.name}
                  </span>
                  {member.role === 'host' && (
                    <span className="shrink-0 rounded bg-primary/15 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-primary">
                      Host
                    </span>
                  )}
                </span>
                <span className="text-[11px] text-muted">{online ? 'Watching now' : 'Offline'}</span>
              </span>
              {canRemove && (
                <button
                  type="button"
                  onClick={() => onRemove(member)}
                  aria-label={`Remove ${member.name} from the room`}
                  title={`Remove ${member.name}`}
                  className="grid size-7 shrink-0 place-items-center rounded-full border border-line text-muted transition hover:border-primary/60 hover:text-primary"
                >
                  <X className="size-3.5" aria-hidden="true" />
                </button>
              )}
            </li>
          )
        })}
      </ul>
      <p className="mt-2 text-[11px] leading-relaxed text-muted">
        Only these people can open this room and read the chat.
      </p>
    </Panel>
  )
}

export function RoomPage({
  code,
  stream,
  onRequireAuth,
}: {
  code: string
  stream: MatchStream
  onRequireAuth: () => void
}) {
  const { user, ready } = useAuth()
  const room = useRoom(code)
  const [copied, setCopied] = useState<'idle' | 'copied' | 'failed'>('idle')
  const [joining, setJoining] = useState(false)
  const [pendingId, setPendingId] = useState<number | null>(null)
  const [confirmEnd, setConfirmEnd] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const [publicAppUrl, setPublicAppUrl] = useState<string | null>(null)
  const [selectedPlayer, setSelectedPlayer] = useState<string | null>(null)
  const authPrompted = useRef(false)
  const closePlayer = useCallback(() => setSelectedPlayer(null), [])

  const roomName = room.room?.name
  const admittedRoomName = room.phase === 'admitted' && room.room ? room.room.name : null

  useEffect(() => {
    if (!admittedRoomName) return
    writeWatchedRoom({ code, name: admittedRoomName })
  }, [admittedRoomName, code])

  useEffect(() => {
    if (room.phase === 'closed' || room.phase === 'removed' || room.phase === 'not_found') {
      clearWatchedRoom(code)
    }
  }, [room.phase, code])
  const isPrivatePreviewHost =
    typeof window !== 'undefined' && window.location.hostname.endsWith('.v0.build')
  const inviteHostIsPrivate = isPrivatePreviewHost && !publicAppUrl

  useEffect(() => {
    if (roomName) document.title = `${roomName} · Watch party — Krikbuzz`
  }, [roomName])

  useEffect(() => {
    let cancelled = false
    api
      .config()
      .then((res) => {
        if (!cancelled) setPublicAppUrl(res.publicAppUrl)
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (!ready || user || room.phase !== 'anonymous' || authPrompted.current) return
    authPrompted.current = true
    onRequireAuth()
  }, [ready, user, room.phase, onRequireAuth])

  useEffect(() => {
    if (copied === 'idle') return
    const timer = window.setTimeout(() => setCopied('idle'), 2200)
    return () => window.clearTimeout(timer)
  }, [copied])

  const inviteUrl = useCallback(() => {
    const base = (publicAppUrl || window.location.href.split('#')[0]).replace(/\/+$/, '')
    return `${base}/#/room/${code}`
  }, [code, publicAppUrl])

  const copyInvite = useCallback(async () => {
    const url = inviteUrl()
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url)
        setCopied('copied')
        return
      }
    } catch {
      // Clipboard permission can be blocked inside embedded previews; fall back below.
    }
    try {
      const textarea = document.createElement('textarea')
      textarea.value = url
      textarea.setAttribute('readonly', '')
      textarea.style.position = 'fixed'
      textarea.style.opacity = '0'
      document.body.appendChild(textarea)
      textarea.select()
      const ok = document.execCommand('copy')
      document.body.removeChild(textarea)
      setCopied(ok ? 'copied' : 'failed')
    } catch {
      setCopied('failed')
    }
  }, [inviteUrl])

  const requestJoin = async () => {
    if (joining) return
    setJoining(true)
    await room.requestJoin()
    setJoining(false)
  }

  const decide = async (request: RoomJoinRequest, action: 'approve' | 'decline') => {
    setPendingId(request.id)
    await room.decideRequest(request.id, action)
    setPendingId(null)
  }

  const removeMember = async (member: RoomMember) => {
    await room.removeMember(member.userId)
  }

  const leave = async () => {
    setLeaving(true)
    const ok = await room.leaveRoom()
    setLeaving(false)
    if (ok) {
      clearWatchedRoom(code)
      window.location.hash = '#/party'
    }
  }

  const endRoom = async () => {
    const ok = await room.endRoom()
    if (ok) {
      clearWatchedRoom(code)
      setConfirmEnd(false)
    }
  }

  if (room.phase === 'loading') return <RoomSkeleton />

  if (room.phase === 'error') {
    return (
      <RoomNotice
        eyebrow="Watch party"
        title="Could not open this watch party"
        body={room.error ?? 'Something went wrong on the way into the room.'}
        icon={<RefreshCw className="size-5" aria-hidden="true" />}
      >
        <button type="button" onClick={room.refresh} className={primaryButton}>
          <RefreshCw className="size-4" aria-hidden="true" /> Try again
        </button>
        <a href="#/live" className={quietButton}>
          Back to the live match
        </a>
      </RoomNotice>
    )
  }

  if (room.phase === 'not_found') {
    return (
      <RoomNotice
        eyebrow="Invite link"
        title="This room link is not valid"
        body="The watch party may have ended, or the link was copied incompletely. Ask your friend for a fresh link, or start your own room."
        icon={<Link2 className="size-5" aria-hidden="true" />}
      >
        <a href="#/party" className={primaryButton}>
          Start your own watch party
        </a>
        <a href="#/live" className={quietButton}>
          Watch the live match
        </a>
      </RoomNotice>
    )
  }

  if (room.phase === 'closed') {
    return (
      <RoomNotice
        eyebrow="Watch party"
        title={room.room ? `${room.room.name} has ended` : 'This watch party has ended'}
        body="The host closed this room. Start a fresh one to watch the next game together — everyone will need a new invite link."
        icon={<Clock className="size-5" aria-hidden="true" />}
      >
        <a href="#/party" className={primaryButton}>
          <UserPlus className="size-4" aria-hidden="true" /> Start a new watch party
        </a>
        <a href="#/live" className={quietButton}>
          Watch the live match
        </a>
      </RoomNotice>
    )
  }

  if (room.phase === 'anonymous') {
    const info = room.room
    return (
      <RoomNotice
        eyebrow="Watch party invite"
        title={info ? `You're invited to ${info.name}` : "You're invited to a watch party"}
        body={
          info
            ? `Hosted by ${info.hostName} with ${info.memberCount} ${info.memberCount === 1 ? 'person' : 'people'} inside. Sign in to ask the host for entry — random fans cannot get in.`
            : 'Sign in to ask the host for entry.'
        }
        icon={<Lock className="size-5" aria-hidden="true" />}
      >
        <button type="button" onClick={onRequireAuth} className={primaryButton}>
          Sign in to request to join
        </button>
        <a href="#/live" className={quietButton}>
          Watch the live match
        </a>
      </RoomNotice>
    )
  }

  if (room.phase === 'removed') {
    return (
      <RoomNotice
        eyebrow="Watch party"
        title="You're no longer in this room"
        body="You left the watch party, or the host removed you from it. You can ask to join again from the invite link, or start your own room."
        icon={<LogOut className="size-5" aria-hidden="true" />}
      >
        <a href="#/party" className={primaryButton}>
          <Users className="size-4" aria-hidden="true" /> Your watch parties
        </a>
        <a href="#/live" className={quietButton}>
          Watch the live match
        </a>
      </RoomNotice>
    )
  }

  if (room.phase === 'pending') {
    const info = room.room
    return (
      <RoomNotice
        eyebrow="Watch party"
        title="Waiting for the host"
        body={
          info
            ? `Your request to join ${info.name} is with ${info.hostName}. Keep this page open — you'll walk into the room automatically the moment you're admitted.`
            : 'Keep this page open — you will walk in the moment the host admits you.'
        }
        icon={
          <span className="relative grid place-items-center">
            <span aria-hidden="true" className="absolute size-12 animate-ping rounded-full bg-primary/20" />
            <Clock className="size-5" aria-hidden="true" />
          </span>
        }
      >
        <a href="#/live" className={quietButton}>
          Watch the live match while you wait
        </a>
        <button
          type="button"
          onClick={() => {
            window.location.hash = '#/party'
          }}
          className={quietButton}
        >
          Your watch parties
        </button>
      </RoomNotice>
    )
  }

  if (room.phase === 'none' || room.phase === 'declined') {
    const info = room.room
    const declined = room.phase === 'declined'
    return (
      <RoomNotice
        eyebrow="Watch party invite"
        title={info ? (declined ? `Not admitted to ${info.name}` : `Join ${info.name}`) : 'Join the watch party'}
        body={
          info
            ? declined
              ? `${info.hostName} declined your request. If you think that was a mistake, you can ask again — the host still decides.`
              : `Send a request to ${info.hostName}. You'll only see the room and its chat once the host accepts you.`
            : 'Send a request to the host.'
        }
        icon={declined ? <X className="size-5" aria-hidden="true" /> : <ShieldCheck className="size-5" aria-hidden="true" />}
      >
        <button type="button" onClick={() => void requestJoin()} disabled={joining} className={primaryButton}>
          {joining ? (
            <Loader2 className="size-4 animate-spin" aria-hidden="true" />
          ) : (
            <UserPlus className="size-4" aria-hidden="true" />
          )}
          {declined ? 'Request again' : 'Request to join'}
        </button>
        <a href="#/live" className={quietButton}>
          Watch the live match
        </a>
        {room.error && (
          <p role="alert" className="basis-full rounded-lg border border-primary/40 bg-primary/10 px-3 py-2 text-sm text-primary">
            {room.error}
          </p>
        )}
      </RoomNotice>
    )
  }

  const info = room.room
  if (!info) return <RoomSkeleton />

  const isHost = room.role === 'host'
  const onlineSet = new Set(room.online)
  const currentUserId = user?.id ?? ''
  const match = stream.match
  const live = stream.live

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-4">
      <section
        aria-labelledby="room-title"
        className="relative overflow-hidden rounded-3xl border dugout border-foreground/10 shadow-[inset_0_1px_0_rgba(245,241,227,0.06)]"
      >
        <div
          aria-hidden="true"
          className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-primary/70 to-transparent"
        />
        <div className="flex flex-col gap-4 p-5 sm:p-6 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0">
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 font-display text-[11px] font-semibold uppercase tracking-[0.2em] text-primary">
              <span className="inline-flex items-center gap-1.5">
                <Lock className="size-3" aria-hidden="true" /> Private watch party
              </span>
              <span aria-hidden="true" className="text-line">
                ·
              </span>
              <span className="inline-flex items-center gap-1.5 text-accent">
                <span aria-hidden="true" className="size-1.5 animate-pulse rounded-full bg-accent" />
                {onlineSet.size} online now
              </span>
            </p>
            <h1
              id="room-title"
              className="mt-1 font-display text-2xl font-extrabold tracking-tight text-foreground text-balance sm:text-3xl"
            >
              {info.name}
            </h1>
            <p className="mt-1.5 text-sm text-muted">
              Hosted by <span className="font-semibold text-foreground">{info.hostName}</span>
              <span aria-hidden="true" className="mx-1.5 text-line">
                ·
              </span>
              {room.members.length} of {info.capacity} seats taken
              <span aria-hidden="true" className="mx-1.5 text-line">
                ·
              </span>
              <span className="inline-flex items-center gap-1 align-middle">
                <Radio className="size-3 text-accent" aria-hidden="true" /> Same live match, everyone in sync
              </span>
            </p>
          </div>

          <div className="flex shrink-0 flex-col gap-2 lg:items-end">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void copyInvite()}
                className="inline-flex h-10 items-center gap-2 rounded-xl bg-primary px-3.5 text-sm font-bold text-primary-foreground transition hover:brightness-110 active:scale-[0.98]"
              >
                {copied === 'copied' ? (
                  <Check className="size-4" aria-hidden="true" />
                ) : (
                  <Copy className="size-4" aria-hidden="true" />
                )}
                {copied === 'copied' ? 'Invite link copied' : 'Copy invite link'}
              </button>
              {isHost ? (
                confirmEnd ? (
                  <span className="inline-flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void endRoom()}
                      className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-primary/60 bg-primary/15 px-3.5 text-sm font-bold text-primary transition hover:bg-primary/25"
                    >
                      Confirm end
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmEnd(false)}
                      className="inline-flex h-10 items-center rounded-xl border border-line px-3 text-sm font-semibold text-muted transition hover:text-foreground"
                    >
                      Cancel
                    </button>
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmEnd(true)}
                    className={quietButton}
                  >
                    End room
                  </button>
                )
              ) : (
                <button type="button" onClick={() => void leave()} disabled={leaving} className={quietButton}>
                  {leaving ? (
                    <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <LogOut className="size-4" aria-hidden="true" />
                  )}
                  Leave room
                </button>
              )}
            </div>
            <p className="max-w-full truncate text-[11px] text-muted lg:text-right" title={inviteUrl()}>
              Share link: <span className="font-semibold text-foreground/80">#/room/{code}</span>
            </p>
            {inviteHostIsPrivate && (
              <p className="max-w-xs text-[11px] leading-relaxed text-primary lg:text-right">
                {
                  'This is a private v0 preview link: anyone outside your session sees "Unauthorized" before Krikbuzz loads. Set PUBLIC_APP_URL to a public deployment so invites open Krikbuzz directly.'
                }
              </p>
            )}
            {copied === 'failed' && (
              <p role="alert" className="text-[11px] text-primary">
                Copy failed — select the link above and copy it manually.
              </p>
            )}
          </div>
        </div>
      </section>

      {room.error && (
        <p
          role="alert"
          className="flex items-center justify-between gap-3 rounded-xl border border-primary/40 bg-primary/10 px-3.5 py-2.5 text-sm text-primary"
        >
          <span>{room.error}</span>
          <button
            type="button"
            onClick={room.clearError}
            aria-label="Dismiss error"
            className="grid size-7 shrink-0 place-items-center rounded-full border border-primary/40 transition hover:bg-primary/15"
          >
            <X className="size-3.5" aria-hidden="true" />
          </button>
        </p>
      )}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_370px] lg:items-start lg:gap-6">
        <div className="flex min-w-0 flex-col gap-4">
          {match && live ? (
            <Scoreboard
              match={match}
              live={live}
              balls={stream.balls}
              scorecard={stream.scorecard}
              onSelectPlayer={setSelectedPlayer}
            />
          ) : stream.loadError ? (
            <div className="rounded-3xl border border-primary/40 bg-surface p-6 text-center">
              <p className="font-display text-lg font-bold text-foreground">The live match could not connect</p>
              <p className="mx-auto mt-1.5 max-w-md text-sm text-muted">{stream.loadError}</p>
              <button type="button" onClick={stream.reconnect} className={cn(primaryButton, 'mt-4')}>
                <RefreshCw className="size-4" aria-hidden="true" /> Try again
              </button>
            </div>
          ) : (
            <ScoreSkeleton />
          )}

          {stream.progress && <LiveStats progress={stream.progress} />}
        </div>

        <div className="flex min-w-0 flex-col gap-4">
          {isHost && (
            <JoinRequestsPanel
              requests={room.requests}
              pendingId={pendingId}
              onDecide={(request, action) => void decide(request, action)}
            />
          )}
          <RoomChat
            messages={room.messages}
            currentUserId={currentUserId}
            connected={room.connected}
            typing={room.typing}
            onSend={room.sendMessage}
            onTyping={room.notifyTyping}
            onRequireAuth={onRequireAuth}
          />
          <MembersPanel
            members={room.members}
            onlineSet={onlineSet}
            currentUserId={currentUserId}
            isHost={isHost}
            onRemove={(member) => void removeMember(member)}
          />
        </div>
      </div>

      <BallFeed
        balls={stream.balls}
        loaded={stream.loaded}
        loadError={stream.loadError}
        onRetry={stream.reconnect}
      />

      <PlayerStatsDialog name={selectedPlayer} onClose={closePlayer} />
    </div>
  )
}
