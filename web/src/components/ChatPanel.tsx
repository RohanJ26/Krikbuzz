import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { Loader2, MessageSquare, Send } from 'lucide-react'
import type { ChatMessage } from '../types'
import { ApiError, api } from '../lib/api'
import { useAuth } from '../lib/auth'
import { formatTime } from '../lib/format'
import { cn } from '../lib/cn'
import { Panel } from './Panel'

type ChatPanelProps = {
  messages: ChatMessage[]
  onMessage: (message: ChatMessage) => void
  onRequireAuth: () => void
}

export function ChatPanel({ messages, onMessage, onRequireAuth }: ChatPanelProps) {
  const { user, ready } = useAuth()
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
    if (!user) {
      onRequireAuth()
      return
    }
    setSending(true)
    setError(null)
    try {
      const res = await api.sendChat(trimmed)
      onMessage(res.message)
      setText('')
      stickRef.current = true
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 401) {
          setError('Your session expired. Sign in again to chat.')
          onRequireAuth()
        } else if (err.status === 422) {
          setError('That message was blocked by AI moderation. Keep it civil for the stands.')
        } else if (err.status === 429) {
          const seconds = Number(err.extra?.retryAfterSeconds)
          setError(
            `You are sending messages too fast. Try again in ${Number.isFinite(seconds) && seconds > 0 ? seconds : 5}s.`,
          )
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

  return (
    <Panel
      id="chat"
      eyebrow="Live room"
      title="Fan chat"
      icon={<MessageSquare className="size-4 text-primary" aria-hidden="true" />}
      action={
        <span className="rounded-full border border-line bg-background/50 px-2.5 py-1 text-[11px] font-semibold text-muted">
          5 msgs / 10s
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
        aria-label="Fan chat messages"
        className="scroll-slim flex max-h-64 min-h-36 flex-col gap-3 overflow-y-auto pr-1"
      >
        {messages.length === 0 ? (
          <p className="m-auto px-4 text-center text-sm leading-relaxed text-muted">
            Quiet in the stands right now. Sign in and start the chant.
          </p>
        ) : (
          messages.map((message) => {
            const mine = Boolean(user && message.userId === user.id)
            return (
              <div
                key={message.id}
                className={cn('flex flex-col gap-0.5', mine ? 'items-end' : 'items-start')}
              >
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

      <div className="mt-3 border-t border-foreground/10 pt-3">
        {user ? (
          <form onSubmit={send} className="flex items-center gap-2">
            <label htmlFor="chat-input" className="sr-only">
              Message the fan chat
            </label>
            <input
              id="chat-input"
              type="text"
              value={text}
              maxLength={400}
              autoComplete="off"
              onChange={(event) => {
                setText(event.target.value)
                if (error) setError(null)
              }}
              onKeyDown={handleKeyDown}
              placeholder="Say something to the stands…"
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
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed border-line px-3 py-2.5">
            <p className="text-sm text-muted">Sign in to join the fan chat live.</p>
            <button
              type="button"
              onClick={onRequireAuth}
              disabled={!ready}
              className="inline-flex h-9 items-center rounded-full bg-primary px-3.5 text-sm font-bold text-primary-foreground transition hover:brightness-110 disabled:opacity-60"
            >
              Sign in to chat
            </button>
          </div>
        )}
        {error && (
          <p role="alert" className="mt-2 rounded-lg border border-primary/40 bg-primary/10 px-3 py-2 text-sm text-primary">
            {error}
          </p>
        )}
        {user && text.length > 320 && (
          <p className="mt-1.5 text-right text-[11px] text-muted tabular">{400 - text.length} characters left</p>
        )}
      </div>
    </Panel>
  )
}
