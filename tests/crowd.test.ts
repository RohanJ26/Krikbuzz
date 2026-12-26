import { describe, expect, it } from 'vitest'
import {
  pointsForPick,
  resolveOverCall,
  spotlightKindFor,
  winnerOptionFromResult,
  overSeed,
  type OverBall,
} from '../server/crowd'

describe('crowd question rotation', () => {
  it('asks a different question in every over of an innings', () => {
    for (const cycle of [1, 2, 3, 7]) {
      for (const innings of [1, 2]) {
        const kinds = [0, 1, 2, 3, 4].map((over) => spotlightKindFor(cycle, innings, over))
        expect(new Set(kinds).size).toBe(5)
        for (let i = 1; i < kinds.length; i += 1) expect(kinds[i]).not.toBe(kinds[i - 1])
      }
    }
  })

  it('shifts the rotation between innings and games so the bank gets full use', () => {
    const game1 = [0, 1, 2, 3, 4].map((over) => spotlightKindFor(1, 1, over))
    const game1Second = [0, 1, 2, 3, 4].map((over) => spotlightKindFor(1, 2, over))
    const game2 = [0, 1, 2, 3, 4].map((over) => spotlightKindFor(2, 1, over))
    expect(game1Second[0]).not.toBe(game1[0])
    expect(game2[0]).not.toBe(game1[0])
  })

  it('builds each question with bounded, unique options', () => {
    for (const kind of ['over-runs', 'boundary', 'wicket', 'six', 'extra', 'dot-balls'] as const) {
      const seed = overSeed(2, kind)
      expect(seed.question).toContain('Over 3')
      const ids = seed.options.map((option) => option.id)
      expect(new Set(ids).size).toBe(ids.length)
      expect([2, 3]).toContain(ids.length)
    }
  })
})

describe('crowd answer resolution', () => {
  const quietOver: OverBall[] = [
    { runs_bat: 1, total_runs: 1, extra_type: null, is_wicket: false },
    { runs_bat: 0, total_runs: 0, extra_type: null, is_wicket: false },
    { runs_bat: 0, total_runs: 0, extra_type: null, is_wicket: false },
    { runs_bat: 2, total_runs: 2, extra_type: null, is_wicket: false },
    { runs_bat: 0, total_runs: 0, extra_type: null, is_wicket: false },
    { runs_bat: 0, total_runs: 0, extra_type: null, is_wicket: false },
  ]
  const bigOver: OverBall[] = [
    { runs_bat: 6, total_runs: 6, extra_type: null, is_wicket: false },
    { runs_bat: 4, total_runs: 4, extra_type: null, is_wicket: false },
    { runs_bat: 0, total_runs: 1, extra_type: 'wide', is_wicket: false },
    { runs_bat: 0, total_runs: 0, extra_type: null, is_wicket: true },
    { runs_bat: 1, total_runs: 1, extra_type: null, is_wicket: false },
  ]

  it('resolves run buckets and dot-ball buckets with an adjacent partial credit', () => {
    const quietRuns = resolveOverCall('over-runs', quietOver, 3, 1)
    expect(quietRuns.correctOption).toBe('0-5')
    expect(quietRuns.partialOptions).toEqual(['6-10'])
    expect(pointsForPick('0-5', quietRuns)).toBe(10)
    expect(pointsForPick('6-10', quietRuns)).toBe(3)
    expect(pointsForPick('11+', quietRuns)).toBe(0)

    const busyRuns = resolveOverCall('over-runs', bigOver, 12, 1)
    expect(busyRuns.correctOption).toBe('11+')
    expect(pointsForPick('6-10', busyRuns)).toBe(3)

    const dots = resolveOverCall('dot-balls', quietOver, 3, 1)
    expect(dots.correctOption).toBe('4+')
    expect(dots.resultLabel).toBe('4 dot balls in Over 2')
  })

  it('resolves yes/no questions from ball facts only', () => {
    expect(resolveOverCall('boundary', quietOver, 3, 0).correctOption).toBe('no')
    expect(resolveOverCall('boundary', bigOver, 12, 0).correctOption).toBe('yes')
    expect(resolveOverCall('wicket', quietOver, 3, 0).correctOption).toBe('no')
    expect(resolveOverCall('wicket', bigOver, 12, 0).correctOption).toBe('yes')
    expect(resolveOverCall('six', bigOver, 12, 0).correctOption).toBe('yes')
    expect(resolveOverCall('extra', bigOver, 12, 0).correctOption).toBe('yes')
    expect(resolveOverCall('extra', quietOver, 3, 0).correctOption).toBe('no')
    expect(pointsForPick('yes', resolveOverCall('extra', quietOver, 3, 0))).toBe(0)
    expect(pointsForPick('no', resolveOverCall('extra', quietOver, 3, 0))).toBe(10)
    expect(pointsForPick('yes', resolveOverCall('extra', bigOver, 12, 0))).toBe(10)
  })

  it('maps stored results to the winner call', () => {
    expect(winnerOptionFromResult('Mumbai Meteors', 'Chennai Chargers', 'Mumbai Meteors won by 12 runs')).toBe('a')
    expect(winnerOptionFromResult('Mumbai Meteors', 'Chennai Chargers', 'Chennai Chargers won by 3 wickets')).toBe('b')
    expect(winnerOptionFromResult('Mumbai Meteors', 'Chennai Chargers', 'Match tied')).toBe('tie')
    expect(winnerOptionFromResult('Mumbai Meteors', 'Chennai Chargers', null)).toBeNull()
  })
})
