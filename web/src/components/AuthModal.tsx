import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Loader2, X } from 'lucide-react'
import { ApiError } from '../lib/api'
import { useAuth } from '../lib/auth'
import { cn } from '../lib/cn'

type AuthModalProps = {
  onClose: () => void
}

type Mode = 'login' | 'signup'

const inputClass =
  'w-full rounded-xl border border-line bg-background/70 px-3.5 py-2.5 text-sm text-foreground placeholder:text-muted/70 transition focus:border-primary/70 focus:outline-none'

export function AuthModal({ onClose }: AuthModalProps) {
  const { login, signup } = useAuth()
  const [mode, setMode] = useState<Mode>('login')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const firstFieldRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    firstFieldRef.current?.focus()
  }, [mode])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  const switchMode = (next: Mode) => {
    setMode(next)
    setError(null)
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (submitting) return
    const cleanEmail = email.trim()
    if (!cleanEmail || !password) {
      setError('Enter your email and password.')
      return
    }
    if (mode === 'signup' && password.length < 6) {
      setError('Password must be at least 6 characters.')
      return
    }
    setSubmitting(true)
    setError(null)
    try {
      if (mode === 'signup') {
        await signup(name.trim(), cleanEmail, password)
      } else {
        await login(cleanEmail, password)
      }
      onClose()
    } catch (err) {
      if (err instanceof ApiError) setError(err.message)
      else setError('Something went wrong. Try again.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 grid place-items-center bg-background/80 p-4 backdrop-blur-sm"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="auth-title"
        className="dugout w-full max-w-sm animate-rise rounded-2xl border border-primary/30 p-5 shadow-2xl shadow-black/50"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="font-display text-[11px] font-semibold uppercase tracking-[0.2em] text-primary">Krikbuzz account</p>
            <h2
              id="auth-title"
              className="mt-1 font-display text-2xl font-bold uppercase leading-tight tracking-[0.03em] text-foreground"
            >
              {mode === 'login' ? 'Welcome back' : 'Join the stands'}
            </h2>
            <p className="mt-1 text-sm leading-relaxed text-muted">
              {mode === 'login'
                ? 'Sign in to call overs and join the fan chat.'
                : 'Create a free account to call it with the crowd and chat live.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="grid size-8 shrink-0 place-items-center rounded-full border border-line text-muted transition hover:text-foreground"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-1 rounded-xl border border-line bg-background/50 p-1">
          {(['login', 'signup'] as Mode[]).map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => switchMode(item)}
              aria-pressed={mode === item}
              className={cn(
                'rounded-lg px-3 py-1.5 text-sm font-semibold transition',
                mode === item ? 'bg-primary text-primary-foreground' : 'text-muted hover:text-foreground',
              )}
            >
              {item === 'login' ? 'Sign in' : 'Create account'}
            </button>
          ))}
        </div>

        <form className="mt-4 flex flex-col gap-3" onSubmit={handleSubmit} noValidate>
          {mode === 'signup' && (
            <label className="flex flex-col gap-1.5 text-xs font-semibold text-muted">
              Display name
              <input
                ref={mode === 'signup' ? firstFieldRef : undefined}
                type="text"
                name="name"
                autoComplete="name"
                maxLength={60}
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="How the stands will see you"
                className={inputClass}
              />
            </label>
          )}
          <label className="flex flex-col gap-1.5 text-xs font-semibold text-muted">
            Email
            <input
              ref={mode === 'login' ? firstFieldRef : undefined}
              type="email"
              name="email"
              autoComplete="email"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="you@example.com"
              className={inputClass}
            />
          </label>
          <label className="flex flex-col gap-1.5 text-xs font-semibold text-muted">
            Password
            <input
              type="password"
              name="password"
              autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
              required
              minLength={6}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder={mode === 'signup' ? 'At least 6 characters' : 'Your password'}
              className={inputClass}
            />
          </label>

          {error && (
            <p role="alert" className="rounded-lg border border-primary/40 bg-primary/10 px-3 py-2 text-sm text-primary">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="mt-1 inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-primary font-display text-sm font-bold text-primary-foreground transition hover:brightness-110 active:scale-[0.99] disabled:opacity-60"
          >
            {submitting && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}
            {mode === 'login' ? 'Sign in' : 'Create account'}
          </button>
        </form>

        <p className="mt-4 text-center text-xs text-muted">
          {mode === 'login' ? 'New to Krikbuzz? ' : 'Already have an account? '}
          <button
            type="button"
            onClick={() => switchMode(mode === 'login' ? 'signup' : 'login')}
            className="font-semibold text-primary underline-offset-4 hover:underline"
          >
            {mode === 'login' ? 'Create an account' : 'Sign in instead'}
          </button>
        </p>
      </div>
    </div>
  )
}
