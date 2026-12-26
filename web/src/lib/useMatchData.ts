import { useCallback, useEffect, useState } from 'react'
import type {
  CrowdView,
  Forecast,
  GameBallsResponse,
  MatchScorecardResponse,
  MatchSquadsResponse,
  PlayerStatsResponse,
  PredictionView,
} from '../types'
import { MATCH_ID, api } from './api'

type Resource<T> = {
  data: T | null
  loading: boolean
  error: string | null
  retry: () => void
}

function useKeyedResource<T>(
  key: string | null,
  load: (signal: AbortSignal) => Promise<T>,
  options: { keepData?: boolean } = {},
): Resource<T> {
  const keepData = options.keepData === true
  const [state, setState] = useState<{ key: string | null; data: T | null }>({ key: null, data: null })
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(key != null)
  const [tick, setTick] = useState(0)

  useEffect(() => {
    if (key == null) {
      if (!keepData) {
        setState({ key: null, data: null })
        setLoading(false)
        setError(null)
      }
      return
    }
    const controller = new AbortController()
    let disposed = false
    setLoading(true)
    load(controller.signal)
      .then((result) => {
        if (disposed) return
        setState({ key, data: result })
        setError(null)
        setLoading(false)
      })
      .catch((err) => {
        if (disposed || (err as Error).name === 'AbortError') return
        setError((err as Error).message || 'Could not load the data')
        setLoading(false)
      })
    return () => {
      disposed = true
      controller.abort()
    }
    // load is created inline by the caller; key/tick describe when to refetch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, tick, keepData])

  const retry = useCallback(() => {
    setError(null)
    setTick((value) => value + 1)
  }, [])

  const data = keepData || state.key === key ? state.data : null
  return { data, loading, error, retry }
}

export function useGameBalls(matchId: string, cycle: number): Resource<GameBallsResponse> {
  return useKeyedResource(`cycle-${cycle}`, (signal) => api.gameBalls(matchId, signal), { keepData: true })
}

export function useLiveScorecard(matchId: string, refreshKey: string | null): Resource<MatchScorecardResponse> {
  return useKeyedResource(refreshKey, (signal) => api.scorecard(matchId, signal), { keepData: true })
}

export function useSquads(matchId: string, refreshKey: string | null): Resource<MatchSquadsResponse> {
  return useKeyedResource(refreshKey, (signal) => api.squads(matchId, signal), { keepData: true })
}

export function usePlayerStats(name: string | null, matchId = MATCH_ID): Resource<PlayerStatsResponse> {
  return useKeyedResource(name, (signal) => api.playerStats(name ?? '', matchId, signal))
}

export function useForecast(matchId: string, refreshKey: string | null): Resource<Forecast> {
  return useKeyedResource(refreshKey, (signal) => api.forecast(matchId, signal), { keepData: true })
}

export function useCrowd(matchId: string, refreshKey: string | null): Resource<CrowdView> {
  return useKeyedResource(refreshKey, (signal) => api.crowd(matchId, signal), { keepData: true })
}

export function usePrediction(matchId: string, refreshKey: string | null): Resource<PredictionView> {
  return useKeyedResource(refreshKey, (signal) => api.prediction(matchId, signal), { keepData: true })
}
