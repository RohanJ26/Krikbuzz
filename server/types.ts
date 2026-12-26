export type MatchRow = {
  id: string
  title: string
  venue: string
  team_a: string
  team_b: string
  overs_per_innings: number
  wickets_per_innings: number
  cycle: number
  innings: number
  over: number
  balls_in_over: number
  over_deliveries: number
  legal_balls: number
  runs: number
  wickets: number
  extras: number
  target: number | null
  last_result: string | null
  last_seq: number
  striker: string
  non_striker: string
  next_batter_index: number
  simulation_enabled: boolean
  status: string
  updated_at: Date | string
}

export type BallRow = {
  id: number
  match_id: string
  seq: number
  cycle: number
  innings: number
  over: number
  ball_in_over: number
  legal: boolean
  runs_bat: number
  extras: number
  extra_type: string | null
  total_runs: number
  is_wicket: boolean
  wicket_type: string | null
  batter: string
  non_striker: string
  bowler: string
  label: string
  score_runs: number
  score_wickets: number
  score_legal_balls: number
  target: number | null
  commentary: string | null
  created_at: Date | string
}

export type InningsRow = {
  id: number
  match_id: string
  cycle: number
  innings: number
  batting_team: string
  bowling_team: string
  runs: number
  wickets: number
  legal_balls: number
  extras: number
  target: number | null
  completed: boolean
  summary: string | null
  highlights: string[] | null
  created_at: Date | string
  completed_at: Date | string | null
}

export type ChatRow = {
  id: number
  match_id: string
  user_id: string
  user_name: string
  text: string
  created_at: Date | string
}

export type BattingLine = {
  name: string
  runs: number
  balls: number
  fours: number
  sixes: number
  strikeRate: number
  out: boolean
  dismissal: string | null
}

export type BowlingLine = {
  name: string
  overs: string
  balls: number
  runs: number
  wickets: number
  economy: number
  wides: number
  noBalls: number
}

export type Scorecard = {
  batting: BattingLine[]
  bowling: BowlingLine[]
}
