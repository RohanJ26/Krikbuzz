import { describe, expect, it } from 'vitest'
import {
  bucketForRuns,
  computeResult,
  computeUpcomingOver,
  fallbackCommentary,
  formatBallLabel,
  outcomeSummary,
  oversText,
  requiredRate,
  rollOutcome,
  runRate,
  type CommentaryInput,
} from '../server/cricket'

describe('cricket scoring maths', () => {
  it('formats overs from legal balls only', () => {
    expect(oversText(0)).toBe('0.0')
    expect(oversText(5)).toBe('0.5')
    expect(oversText(6)).toBe('1.0')
    expect(oversText(23)).toBe('3.5')
    expect(oversText(-4)).toBe('0.0')
  })

  it('computes run rate and required rate', () => {
    expect(runRate(30, 0)).toBe(0)
    expect(runRate(30, 24)).toBe(7.5)
    expect(requiredRate(40, 12, null, 5)).toBeNull()
    expect(requiredRate(40, 12, 55, 5)).toBe(5)
    expect(requiredRate(40, 24, 55, 5)).toBe(15)
    expect(requiredRate(40, 30, 55, 5)).toBeNull()
    expect(requiredRate(60, 12, 55, 5)).toBe(0)
  })

  it('buckets over runs into 0-5, 6-10, 11+', () => {
    expect(bucketForRuns(0)).toBe('0-5')
    expect(bucketForRuns(5)).toBe('0-5')
    expect(bucketForRuns(6)).toBe('6-10')
    expect(bucketForRuns(10)).toBe('6-10')
    expect(bucketForRuns(11)).toBe('11+')
    expect(bucketForRuns(24)).toBe('11+')
  })

  it('labels deliveries including extras', () => {
    expect(formatBallLabel(0, 1, null)).toBe('0.1')
    expect(formatBallLabel(2, 3, 'wide')).toBe('2.3wd')
    expect(formatBallLabel(4, 6, 'noball')).toBe('4.6nb')
  })

  it('computes the upcoming over and locks once started', () => {
    const base = { innings: 1, overs_per_innings: 5 }
    expect(computeUpcomingOver({ ...base, over: 2, over_deliveries: 0 })).toEqual({
      innings: 1,
      over: 2,
      label: 'Over 3',
    })
    expect(computeUpcomingOver({ ...base, over: 2, over_deliveries: 3 })).toEqual({
      innings: 1,
      over: 3,
      label: 'Over 4',
    })
    expect(computeUpcomingOver({ ...base, over: 4, over_deliveries: 1 })).toBeNull()
    expect(computeUpcomingOver({ ...base, innings: 2, over: 3, over_deliveries: 0 })).toEqual({
      innings: 2,
      over: 3,
      label: 'Over 4',
    })
  })

  it('computes results for chases, ties and defence', () => {
    expect(computeResult('A', 'B', 70, 70, 2, 5)).toBe('B won by 3 wickets')
    expect(computeResult('A', 'B', 70, 69, 4, 5)).toBe('Match tied')
    expect(computeResult('A', 'B', 70, 50, 5, 5)).toBe('A won by 19 runs')
  })
})

describe('outcome simulation', () => {
  it('only produces legal outcomes and respects a seeded rng', () => {
    let seed = 42
    const rng = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296
      return seed / 4294967296
    }
    const sequence = Array.from({ length: 12 }, () => rollOutcome(rng))
    const replay = (() => {
      let s = 42
      const r = () => {
        s = (s * 1664525 + 1013904223) % 4294967296
        return s / 4294967296
      }
      return Array.from({ length: 12 }, () => rollOutcome(r))
    })()
    expect(sequence).toEqual(replay)
    for (const outcome of sequence) {
      if (outcome.kind === 'runs') expect([0, 1, 2, 3, 4, 6]).toContain(outcome.runsBat)
      if (outcome.kind === 'wide') expect(outcome.runsBat).toBe(0)
      if (outcome.kind === 'wicket') expect(outcome.runsBat).toBe(0)
    }
  })

  it('generates distribution-safe outcomes over many rolls', () => {
    let seed = 7
    const rng = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648
      return seed / 2147483648
    }
    let runs = 0
    let wickets = 0
    let extras = 0
    const total = 5000
    for (let i = 0; i < total; i += 1) {
      const outcome = rollOutcome(rng)
      if (outcome.kind === 'wicket') wickets += 1
      else if (outcome.kind === 'runs') runs += outcome.runsBat
      else extras += 1
    }
    expect(wickets / total).toBeGreaterThan(0.03)
    expect(wickets / total).toBeLessThan(0.09)
    expect(extras / total).toBeGreaterThan(0.02)
    expect(extras / total).toBeLessThan(0.07)
    expect(runs / total).toBeGreaterThan(1.1)
    expect(runs / total).toBeLessThan(1.9)
  })
})

describe('fallback commentary and summaries', () => {
  const input: CommentaryInput = {
    seq: 7,
    label: '1.1',
    over: 1,
    legal: true,
    extraType: null,
    runsBat: 4,
    totalRuns: 4,
    isWicket: false,
    wicketType: null,
    batter: 'Aarav Mehta',
    bowler: 'Lakshan Roy',
    score: { runs: 12, wickets: 1, legalBalls: 7, overs: '1.1', target: null },
  }

  it('mentions the ball outcome and score without inventing facts', () => {
    const text = fallbackCommentary(input)
    expect(text).toContain('1.1')
    expect(text).toContain('Aarav Mehta')
    expect(text).toContain('Lakshan Roy')
    expect(text).toContain('12/1')
    expect(text.toLowerCase()).toContain('four')
  })

  it('summarises outcomes consistently', () => {
    expect(outcomeSummary(input)).toBe('4 runs')
    expect(outcomeSummary({ ...input, runsBat: 0, totalRuns: 0 })).toBe('dot ball')
    expect(outcomeSummary({ ...input, isWicket: true, wicketType: 'bowled' })).toBe('wicket (bowled)')
  })
})
