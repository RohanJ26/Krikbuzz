import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { Loader2, Send, ShieldCheck, Sparkles } from 'lucide-react'
import { ApiError, api } from '../lib/api'
import { cn } from '../lib/cn'
import { Panel } from './Panel'

type Exchange = {
  id: number
  question: string
  loading: boolean
  answer?: string
  engine?: 'ai' | 'local'
  toolsUsed?: string[]
  tookMs?: number
  error?: string
}

const SUGGESTIONS = [
  'Who is the top scorer?',
  'Who is batting right now?',
  'What happened in the last over?',
  'How many runs do they need?',
]

export function AskPanel() {
  const [question, setQuestion] = useState('')
  const [thread, setThread] = useState<Exchange[]>([])
  const [pending, setPending] = useState(false)
  const nextId = useRef(1)
  const threadEndRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    threadEndRef.current?.scrollIntoView({ block: 'nearest' })
  }, [thread.length, pending])

  const ask = async (rawQuestion: string) => {
    const clean = rawQuestion.trim()
    if (!clean || pending) return
    const id = nextId.current++
    setThread((prev) => [...prev, { id, question: clean, loading: true }].slice(-5))
    setQuestion('')
    setPending(true)
    try {
      const res = await api.ask(clean)
      setThread((prev) =>
        prev.map((item) =>
          item.id === id
            ? {
                ...item,
                loading: false,
                answer: res.answer,
                engine: res.engine,
                toolsUsed: res.toolsUsed,
                tookMs: res.tookMs,
              }
            : item,
        ),
      )
    } catch (err) {
      const message =
        err instanceof ApiError
          ? err.status === 429
            ? 'Too many questions right now. Give it a few seconds.'
            : err.message
          : 'Could not reach the answer service.'
      setThread((prev) => prev.map((item) => (item.id === id ? { ...item, loading: false, error: message } : item)))
    } finally {
      setPending(false)
    }
  }

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    void ask(question)
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter' && (event.nativeEvent.isComposing || event.keyCode === 229)) {
      event.preventDefault()
    }
  }

  return (
    <Panel
      id="ask"
      eyebrow="Ask the match"
      title="Grounded match Q&A"
      icon={<Sparkles className="size-4 text-primary" aria-hidden="true" />}
    >
      <p className="text-sm leading-relaxed text-muted">
        Answers come from the live scorecard, ball log and leaderboard — never invented numbers.
      </p>

      <form onSubmit={handleSubmit} className="mt-3 flex items-center gap-2">
        <label htmlFor="ask-input" className="sr-only">
          Ask a question about this match
        </label>
        <input
          id="ask-input"
          type="text"
          value={question}
          maxLength={500}
          autoComplete="off"
          onChange={(event) => setQuestion(event.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="e.g. Who is the top scorer?"
          className="h-10 min-w-0 flex-1 rounded-xl border border-line bg-background/70 px-3.5 text-sm text-foreground placeholder:text-muted/70 transition focus:border-primary/70 focus:outline-none"
        />
        <button
          type="submit"
          disabled={pending || !question.trim()}
          aria-label="Ask the match"
          className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary text-primary-foreground transition hover:brightness-110 active:scale-95 disabled:opacity-50"
        >
          {pending ? (
            <Loader2 className="size-4 animate-spin" aria-hidden="true" />
          ) : (
            <Send className="size-4" aria-hidden="true" />
          )}
        </button>
      </form>

      {thread.length === 0 && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {SUGGESTIONS.map((suggestion) => (
            <button
              key={suggestion}
              type="button"
              disabled={pending}
              onClick={() => void ask(suggestion)}
              className="rounded-full border border-line bg-background/50 px-3 py-1.5 text-xs font-medium text-muted transition hover:border-primary/50 hover:text-foreground disabled:opacity-50"
            >
              {suggestion}
            </button>
          ))}
        </div>
      )}

      {thread.length > 0 && (
        <div className="scroll-slim mt-3 flex max-h-96 flex-col gap-3 overflow-y-auto pr-1" aria-live="polite">
          {thread.map((item) => (
            <article key={item.id} className="rounded-xl border border-foreground/10 bg-background/40 p-3">
              <p className="text-xs font-semibold text-muted">
                <span className="uppercase tracking-[0.14em] text-muted/80">You asked</span>
                <span className="mt-1 block text-sm font-semibold text-foreground">{item.question}</span>
              </p>
              <div className="mt-2 border-t border-foreground/10 pt-2">
                {item.loading ? (
                  <p className="flex items-center gap-2 text-sm text-muted">
                    <Loader2 className="size-3.5 animate-spin text-primary" aria-hidden="true" />
                    Reading the scorecard…
                  </p>
                ) : item.error ? (
                  <div className="flex flex-col items-start gap-2">
                    <p role="alert" className="text-sm text-primary">
                      {item.error}
                    </p>
                    <button
                      type="button"
                      onClick={() => void ask(item.question)}
                      disabled={pending}
                      className="rounded-full border border-line px-3 py-1 text-xs font-semibold text-foreground transition hover:border-primary/50 disabled:opacity-50"
                    >
                      Try again
                    </button>
                  </div>
                ) : (
                  <>
                    <p className="whitespace-pre-line text-sm leading-relaxed text-foreground">{item.answer}</p>
                    <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted">
                      <span
                        className={cn(
                          'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-semibold',
                          item.engine === 'ai'
                            ? 'border-primary/40 bg-primary/10 text-primary'
                            : 'border-accent/30 bg-accent/10 text-accent',
                        )}
                      >
                        <ShieldCheck className="size-3" aria-hidden="true" />
                        {item.engine === 'ai' ? 'AI · grounded' : 'Data engine · grounded'}
                      </span>
                      {typeof item.toolsUsed?.length === 'number' && item.toolsUsed.length > 0 && (
                        <span>{item.toolsUsed.length} data checks</span>
                      )}
                      {typeof item.tookMs === 'number' && <span className="tabular">{item.tookMs} ms</span>}
                    </div>
                  </>
                )}
              </div>
            </article>
          ))}
          <div ref={threadEndRef} />
        </div>
      )}
    </Panel>
  )
}
