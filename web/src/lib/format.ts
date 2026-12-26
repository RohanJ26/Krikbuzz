import type { Ball } from '../types'

export function formatTime(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' }).format(date)
}

export function formatClock(iso: string | null): string {
  if (!iso) return ''
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' }).format(date)
}

export function formatDateTime(iso: string | null): string {
  if (!iso) return ''
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date)
}

export function dayLabel(iso: string | null): string {
  if (!iso) return 'Earlier'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return 'Earlier'
  const startOfDay = (value: Date) => new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime()
  const diffDays = Math.round((startOfDay(new Date()) - startOfDay(date)) / 86_400_000)
  if (diffDays === 0) return 'Today'
  if (diffDays === 1) return 'Yesterday'
  return new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'long', year: 'numeric' }).format(date)
}

export function teamNick(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  return parts[parts.length - 1] ?? name
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return '?'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase()
}

export function plural(count: number, word = 'run'): string {
  return `${count} ${word}${count === 1 ? '' : 's'}`
}

export type BallTone = 'wicket' | 'boundary' | 'extra' | 'runs' | 'dot'

export function ballTone(ball: Ball): BallTone {
  if (ball.isWicket) return 'wicket'
  if (ball.extraType) return 'extra'
  if (ball.runsBat >= 4) return 'boundary'
  if (ball.runsBat === 0) return 'dot'
  return 'runs'
}

export function ballChipText(ball: Ball): string {
  if (ball.isWicket) return 'W'
  if (ball.extraType === 'wide') return 'wd'
  if (ball.extraType === 'noball') return 'nb'
  return String(ball.runsBat)
}

export function ballChipClass(ball: Ball): string {
  const tone = ballTone(ball)
  if (tone === 'wicket') return 'border border-accent bg-accent text-accent-foreground shadow-[0_0_14px_rgba(255,90,60,0.4)]'
  if (tone === 'boundary') {
    return 'border border-primary bg-primary text-primary-foreground shadow-[0_0_14px_rgba(255,212,71,0.4)]'
  }
  if (tone === 'extra') return 'border border-accent/60 bg-accent/10 text-accent'
  if (tone === 'dot') return 'border border-foreground/10 bg-surface-2 text-muted'
  return 'border border-foreground/10 bg-surface-2 text-foreground'
}

export function ballHeadline(ball: Ball): string {
  if (ball.isWicket) {
    const how = ball.wicketType ? ` ${ball.wicketType}` : ' out'
    return `Wicket — ${ball.batter}${how} (${ball.bowler})`
  }
  if (ball.extraType === 'wide') {
    return `Wide — ${plural(ball.totalRuns)} added, ${ball.bowler} to ${ball.batter}`
  }
  if (ball.extraType === 'noball') {
    const offBat = ball.runsBat > 0 ? `, ${plural(ball.runsBat)} off the bat` : ''
    return `No ball — ${plural(ball.totalRuns)} in total${offBat}`
  }
  if (ball.runsBat === 4) return `Four — ${ball.batter} off ${ball.bowler}`
  if (ball.runsBat === 6) return `Six — ${ball.batter} off ${ball.bowler}`
  if (ball.runsBat === 0) return `Dot ball — ${ball.bowler} to ${ball.batter}`
  return `${plural(ball.runsBat)} — ${ball.batter} off ${ball.bowler}`
}

export function ballAriaLabel(ball: Ball): string {
  const runText = ball.isWicket
    ? `wicket, ${ball.batter} ${ball.wicketType ?? 'out'}`
    : ball.extraType
      ? `${ball.extraType}, ${plural(ball.totalRuns)}`
      : plural(ball.runsBat)
  return `Ball ${ball.label}: ${runText}, score ${ball.score.runs} for ${ball.score.wickets}`
}
