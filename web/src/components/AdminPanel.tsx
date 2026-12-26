import { useState } from 'react'
import { Loader2, Pause, Play, ShieldAlert, SkipForward } from 'lucide-react'
import { ApiError, api } from '../lib/api'
import { useAuth } from '../lib/auth'
import { Panel } from './Panel'

type AdminPanelProps = {
  simulationEnabled: boolean
}

export function AdminPanel({ simulationEnabled }: AdminPanelProps) {
  const { user } = useAuth()
  const [busy, setBusy] = useState<'start' | 'stop' | 'step' | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  if (!user || user.role !== 'admin') return null

  const run = async (action: 'start' | 'stop' | 'step') => {
    if (busy) return
    setBusy(action)
    setError(null)
    setNotice(null)
    try {
      const res = await api.simulate(action)
      if (action === 'step') setNotice(res.queued ? 'One delivery queued.' : 'Step already pending.')
      else setNotice(action === 'start' ? 'Simulator started.' : 'Simulator paused.')
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.status === 403 ? 'Admin role required for match control.' : err.message)
      } else {
        setError('Match control request failed.')
      }
    } finally {
      setBusy(null)
    }
  }

  return (
    <Panel
      id="admin"
      eyebrow="Admin only"
      title="Match control"
      icon={<ShieldAlert className="size-4 text-primary" aria-hidden="true" />}
      action={
        <span className="rounded-full border border-line bg-background/50 px-2.5 py-1 text-[11px] font-semibold text-muted">
          {simulationEnabled ? 'Running' : 'Paused'}
        </span>
      }
    >
      <p className="text-sm leading-relaxed text-muted">
        Drive the demo match simulator. Every delivery still fans out to every connected fan.
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => void run(simulationEnabled ? 'stop' : 'start')}
          disabled={busy !== null}
          className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-primary px-3.5 text-sm font-bold text-primary-foreground transition hover:brightness-110 disabled:opacity-50"
        >
          {busy === 'start' || busy === 'stop' ? (
            <Loader2 className="size-4 animate-spin" aria-hidden="true" />
          ) : simulationEnabled ? (
            <Pause className="size-4" aria-hidden="true" />
          ) : (
            <Play className="size-4" aria-hidden="true" />
          )}
          {simulationEnabled ? 'Pause simulator' : 'Start simulator'}
        </button>
        <button
          type="button"
          onClick={() => void run('step')}
          disabled={busy !== null}
          className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-line bg-background/50 px-3.5 text-sm font-semibold text-foreground transition hover:border-primary/50 disabled:opacity-50"
        >
          {busy === 'step' ? (
            <Loader2 className="size-4 animate-spin" aria-hidden="true" />
          ) : (
            <SkipForward className="size-4" aria-hidden="true" />
          )}
          Step one ball
        </button>
      </div>
      {error && (
        <p role="alert" className="mt-3 rounded-lg border border-primary/40 bg-primary/10 px-3 py-2 text-sm text-primary">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="mt-3 text-xs font-semibold text-accent">
          {notice}
        </p>
      )}
    </Panel>
  )
}
