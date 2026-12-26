import type { Ball, LiveInfo, Scorecard } from '../types'

export type BatterFigures = {
  runs: number
  balls: number
  fours: number
  sixes: number
  strikeRate: number
}

export type BowlerFigures = {
  overs: string
  balls: number
  runs: number
  wickets: number
  economy: number
  wides: number
  noBalls: number
}

export function oversFromBalls(legalBalls: number): string {
  return `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`
}

export function currentInningsBalls(balls: Ball[], live: LiveInfo): Ball[] {
  return balls
    .filter((ball) => ball.cycle === live.cycle && ball.innings === live.innings)
    .sort((a, b) => a.seq - b.seq)
}

function countsAsBallFaced(ball: Ball): boolean {
  return ball.legal || ball.extraType === 'noball'
}

export function batterFigures(
  scorecard: Scorecard | null | undefined,
  inningsBalls: Ball[],
  name: string,
): BatterFigures {
  const line = scorecard?.batting.find((item) => item.name === name)
  if (line) {
    return {
      runs: line.runs,
      balls: line.balls,
      fours: line.fours,
      sixes: line.sixes,
      strikeRate: line.strikeRate,
    }
  }
  const own = inningsBalls.filter((ball) => ball.batter === name)
  const runs = own.reduce((sum, ball) => sum + ball.runsBat, 0)
  const balls = own.filter(countsAsBallFaced).length
  return {
    runs,
    balls,
    fours: own.filter((ball) => ball.runsBat === 4).length,
    sixes: own.filter((ball) => ball.runsBat === 6).length,
    strikeRate: balls > 0 ? Math.round((runs / balls) * 10000) / 100 : 0,
  }
}

export function bowlerFigures(
  scorecard: Scorecard | null | undefined,
  inningsBalls: Ball[],
  name: string,
): BowlerFigures {
  const line = scorecard?.bowling.find((item) => item.name === name)
  if (line) {
    return {
      overs: line.overs,
      balls: line.balls,
      runs: line.runs,
      wickets: line.wickets,
      economy: line.economy,
      wides: line.wides,
      noBalls: line.noBalls,
    }
  }
  const own = inningsBalls.filter((ball) => ball.bowler === name)
  const balls = own.filter((ball) => ball.legal).length
  const runs = own.reduce((sum, ball) => sum + ball.totalRuns, 0)
  return {
    overs: oversFromBalls(balls),
    balls,
    runs,
    wickets: own.filter((ball) => ball.isWicket && ball.wicketType !== 'run out').length,
    economy: balls > 0 ? Math.round((runs / balls) * 600) / 100 : 0,
    wides: own.filter((ball) => ball.extraType === 'wide').length,
    noBalls: own.filter((ball) => ball.extraType === 'noball').length,
  }
}

export function partnership(inningsBalls: Ball[]): { runs: number; balls: number } {
  let start = 0
  for (let index = inningsBalls.length - 1; index >= 0; index -= 1) {
    if (inningsBalls[index].isWicket) {
      start = index + 1
      break
    }
  }
  const pair = inningsBalls.slice(start)
  return {
    runs: pair.reduce((sum, ball) => sum + ball.totalRuns, 0),
    balls: pair.filter((ball) => ball.legal).length,
  }
}

export function wicketDescription(ball: Ball): string {
  if (ball.wicketType === 'run out') return 'run out'
  if (ball.wicketType === 'caught') return `caught b ${ball.bowler}`
  if (ball.wicketType === 'stumped') return `st b ${ball.bowler}`
  if (ball.wicketType === 'lbw') return `lbw b ${ball.bowler}`
  return `b ${ball.bowler}`
}

export type LastWicket = {
  batter: string
  description: string
  score: string
  overs: string
}

export function lastWicket(inningsBalls: Ball[]): LastWicket | null {
  for (let index = inningsBalls.length - 1; index >= 0; index -= 1) {
    const ball = inningsBalls[index]
    if (ball.isWicket) {
      return {
        batter: ball.batter,
        description: wicketDescription(ball),
        score: `${ball.score.runs}/${ball.score.wickets}`,
        overs: ball.score.overs,
      }
    }
  }
  return null
}
