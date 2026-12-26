import { useEffect, useState } from 'react'

export type Route =
  | { name: 'hub' }
  | { name: 'live' }
  | { name: 'archive'; game: number }
  | { name: 'party' }
  | { name: 'room'; code: string }

export function parseRoute(hash: string): Route {
  const path = hash.replace(/^#/, '').replace(/^\/+/, '').replace(/\/+$/, '')
  if (path === 'live') return { name: 'live' }
  if (path === 'party') return { name: 'party' }
  const room = /^room\/([A-Za-z0-9_-]{8,32})$/.exec(path)
  if (room) return { name: 'room', code: room[1] }
  const match = /^archive\/(\d{1,7})$/.exec(path)
  if (match) {
    const game = Number(match[1])
    if (game > 0) return { name: 'archive', game }
  }
  return { name: 'hub' }
}

export function routeKey(route: Route): string {
  if (route.name === 'live') return 'live'
  if (route.name === 'archive') return `archive-${route.game}`
  if (route.name === 'party') return 'party'
  if (route.name === 'room') return `room-${route.code}`
  return 'hub'
}

export function useRoute(): Route {
  const [route, setRoute] = useState<Route>(() => parseRoute(window.location.hash))

  useEffect(() => {
    const onHashChange = () => setRoute(parseRoute(window.location.hash))
    window.addEventListener('hashchange', onHashChange)
    return () => window.removeEventListener('hashchange', onHashChange)
  }, [])

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' })
  }, [route])

  return route
}
