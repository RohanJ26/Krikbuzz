import { useCallback, useEffect, useState } from 'react'
import type { ArchiveGameResponse, ArchiveResponse } from '../types'
import { ApiError, MATCH_ID, api } from './api'

export function useArchive(matchId: string, liveCycle: number | null) {
  const [data, setData] = useState<ArchiveResponse | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    let disposed = false
    api
      .archive(matchId, controller.signal)
      .then((result) => {
        if (disposed) return
        setData(result)
        setError(null)
        setLoading(false)
      })
      .catch((err) => {
        if (disposed || (err as Error).name === 'AbortError') return
        setError((err as Error).message || 'Could not load the match archive')
        setLoading(false)
      })
    return () => {
      disposed = true
      controller.abort()
    }
  }, [matchId, liveCycle, reloadKey])

  const retry = useCallback(() => {
    setError(null)
    setLoading(true)
    setReloadKey((key) => key + 1)
  }, [])

  return { data, error, loading, retry }
}

export type ArchiveGameState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'live'; liveGameNumber: number }
  | { status: 'missing' }
  | { status: 'ready'; data: ArchiveGameResponse }

export function useArchiveGame(gameNumber: number, matchId = MATCH_ID) {
  const [state, setState] = useState<ArchiveGameState>({ status: 'loading' })
  const [retryKey, setRetryKey] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    let disposed = false
    setState({ status: 'loading' })
    api
      .archiveGame(gameNumber, matchId, controller.signal)
      .then((data) => {
        if (!disposed) setState({ status: 'ready', data })
      })
      .catch((err) => {
        if (disposed || (err as Error).name === 'AbortError') return
        if (err instanceof ApiError && err.code === 'GAME_IS_LIVE') {
          const liveGameNumber =
            typeof err.extra?.liveGameNumber === 'number' ? err.extra.liveGameNumber : gameNumber
          setState({ status: 'live', liveGameNumber })
          return
        }
        if (err instanceof ApiError && err.status === 404) {
          setState({ status: 'missing' })
          return
        }
        setState({ status: 'error', message: (err as Error).message || 'Could not load this game' })
      })
    return () => {
      disposed = true
      controller.abort()
    }
  }, [gameNumber, matchId, retryKey])

  const retry = useCallback(() => setRetryKey((key) => key + 1), [])
  return { state, retry }
}
