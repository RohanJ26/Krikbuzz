import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { Loader2, Lock, Send } from 'lucide-react'
import type { RoomMessage } from '../types'
import type { TypingUser } from '../lib/useRoom'
import { ApiError } from '../lib/api'
import { formatTime } from '../lib/format'
import { cn } from '../lib/cn'
import { Panel } from './Panel'

type RoomChatProps = {
  messages: RoomMessage[]
  currentUserId: string
  connected: boolean
  typing: TypingUser[]
  onSend: (text: string) => Promise<unknown>
  onTyping: () => void
  onRequireAuth: () => void
}

export function RoomChat({
  messages,
  currentUserId,
  connected,
  typing,
  onSend,
  onTyping,
  onRequireAuth,
}: RoomChatProps) {
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const stickRef = useRef(true)

  useEffect(() => {
    const el = listRef.current
    if (el && stickRef.current) el.scrollTop = el.scrollHeight
  }, [messages.length])

  const send = async (event?: FormEvent<HTMLFormElement>) => {
    event?.preventDefault()
    const trimmed = text.trim()
    if (!trimmed || sending) return
    setSending(true)
    setError(null)
    try {
      await onSend(trimmed)
      setText('')
      stickRef.current = true
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 401) {
          setError('Your session expired. Sign in again to keep chatting.')
          onRequireAuth()
        } else if (err.status === 422) {
          setError('That message was blocked by AI moderation. Keep it friendly for the room.')
        } else if (err.status === 429) {
          const seconds = Number(err.extra?.retryAfterSeconds)
          setError(
            `Slow down a little. Try again in ${Number.isFinite(seconds) && seconds > 0 ? seconds : 5}s.`,
          )
        } else if (err.status === 403) {
          setError('You no longer have access to this room.')
        } else {
          setError(err.message)
        }
      } else {
        setError('Message not sent. Check your connection and try again.')
      }
    } finally {
      setSending(false)
    }
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    // Safari fires a final Enter with keyCode 229 after IME composition; never submit on it.
    if (event.key === 'Enter' && (event.nativeEvent.isComposing || event.keyCode === 229)) {
      event.preventDefault()
    }
  }

  const typingLabel =
    typing.length === 0
      ? ''
      : typing.length === 1
        ? `${typing[0].name} is typing…`
        : `${typing[0].name} and ${typing.length - 1} other${typing.length === 2 ? '' : 's'} are typing…`

  return (
    <Panel
      id="room-chat"
      eyebrow="Watch party"
      title="Room chat"
      icon={<Lock className="size-4 text-primary" aria-hidden="true" />}
      action={
        <span
          className={cn(
            'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold',
            connected
              ? 'border-accent/30 bg-accent/10 text-accent'
              : 'border-primary/30 bg-primary/10 text-primary',
          )}
        >
          <span
            aria-hidden="true"
            className={cn('size-1.5 rounded-full', connected ? 'bg-accent' : 'animate-pulse bg-primary')}
          />
          {connected ? 'Members only' : 'Connecting…'}
        </span>
      }
      bodyClassName="px-4 pb-4 pt-2 sm:px-5 sm:pb-5"
    >
      <div
        ref={listRef}
        onScroll={(event) => {
          const el = event.currentTarget
          stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80
        }}
        role="log"
        aria-label="Private room chat messages"
        className="scroll-slim flex max-h-72 min-h-36 flex-col gap-3 overflow-y-auto pr-1"
      >
        {messages.length === 0 ? (
          <p className="m-auto px-4 text-center text-sm leading-relaxed text-muted">
            Nobody has said anything yet. Break the ice — only the people the host admitted can read this.
          </p>
        ) : (
          messages.map((message) => {
            const mine = message.userId === currentUserId
            return (
              <div key={message.id} className={cn('flex flex-col gap-0.5', mine ? 'items-end' : 'items-start')}>
                <div className="flex items-baseline gap-2 text-[11px] text-muted">
                  <span className="font-semibold text-foreground/80">{mine ? 'You' : message.userName}</span>
                  <time dateTime={message.createdAt}>{formatTime(message.createdAt)}</time>
                </div>
                <p
                  className={cn(
                    'max-w-[88%] break-words rounded-2xl px-3 py-2 text-sm leading-relaxed',
                    mine
                      ? 'rounded-br-md bg-primary font-medium text-primary-foreground'
                      : 'rounded-bl-md border border-line bg-background/60 text-foreground',
                  )}
                >
                  {message.text}
                </p>
              </div>
            )
          })
        )}
      </div>

      <div className="mt-2 flex h-4 items-center" aria-live="polite">
        {typingLabel && (
          <p className="flex items-center gap-1.5 text-[11px] font-medium text-muted">
            <span aria-hidden="true" className="flex items-center gap-0.5">
              <span className="size-1 animate-pulse rounded-full bg-accent" />
              <span className="size-1 animate-pulse rounded-full bg-accent [animation-delay:150ms]" />
              <span className="size-1 animate-pulse rounded-full bg-accent [animation-delay:300ms]" />
            </span>
            {typingLabel}
          </p>
        )}
      </div>

      <div className="mt-2 border-t border-foreground/10 pt-3">
        <form onSubmit={send} className="flex items-center gap-2">
          <label htmlFor="room-chat-input" className="sr-only">
            Message your watch party
          </label>
          <input
            id="room-chat-input"
            type="text"
            value={text}
            maxLength={400}
            autoComplete="off"
            onChange={(event) => {
              setText(event.target.value)
              if (error) setError(null)
              onTyping()
            }}
            onKeyDown={handleKeyDown}
            placeholder="Talk to your room…"
            className="h-10 min-w-0 flex-1 rounded-xl border border-line bg-background/70 px-3.5 text-sm text-foreground placeholder:text-muted/70 transition focus:border-primary/70 focus:outline-none"
          />
          <button
            type="submit"
            disabled={sending || !text.trim()}
            aria-label="Send message"
            className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary text-primary-foreground transition hover:brightness-110 active:scale-95 disabled:opacity-50"
          >
            {sending ? (
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            ) : (
              <Send className="size-4" aria-hidden="true" />
            )}
          </button>
        </form>
        {error && (
          <p role="alert" className="mt-2 rounded-lg border border-primary/40 bg-primary/10 px-3 py-2 text-sm text-primary">
            {error}
          </p>
        )}
        <p className="mt-2 text-[11px] text-muted">
          Private to admitted members · 5 messages every 10s
        </p>
      </div>
    </Panel>
  )
}
