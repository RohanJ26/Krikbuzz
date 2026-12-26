export type UserRole = 'fan' | 'admin'

export type User = {
  id: string
  email: string
  name: string
  role: UserRole
}

export type AuthResponse = {
  token: string
  user: User
}

export type UpcomingOver = {
  innings: number
  over: number
  label: string
}

export type Forecast = {
  matchId: string
  cycle: number
  innings: number
  teamA: string
  teamB: string
  teamAShort: string
  teamBShort: string
  battingTeam: string
  battingShort: string
  bowlingTeam: string
  bowlingShort: string
  winProbability: { teamA: number; teamB: number }
  favourite: 'teamA' | 'teamB' | 'even'
  projected: {
    runs: number
    low: number
    high: number
    ballsLeft: number
    wicketsLeft: number
    target: number | null
  }
  headline: string
  samples: number
  ballsObserved: number
  updatedAt: string
}

export type CrowdQuestionKind = 'winner' | 'over-runs' | 'boundary' | 'wicket' | 'six' | 'extra' | 'dot-balls'

export type CrowdOption = {
  id: string
  label: string
  hint: string | null
  votes: number
  pct: number
  isCorrect: boolean | null
}

export type CrowdQuestion = {
  id: number
  kind: CrowdQuestionKind
  cycle: number
  innings: number
  over: number | null
  question: string
  status: 'open' | 'closed'
  options: CrowdOption[]
  totalCalls: number
  myCall: string | null
  myPoints: number | null
  myScored: boolean
  correctOption: string | null
  resultLabel: string | null
}

export type FanStanding = {
  rank: number
  points: number
  callsScored: number
  exactHits: number
  closeHits: number
}

export type CrowdView = {
  matchId: string
  cycle: number
  innings: number
  over: number
  scoring: { correct: number; close: number }
  spotlight: CrowdQuestion
  winner: CrowdQuestion | null
  recent: CrowdQuestion[]
  me: FanStanding | null
}

export type CrowdCallResponse = {
  question: CrowdQuestion
}

export type PredictionBucket = '0-5' | '6-10' | '11+'

export type OverPrediction = {
  id: number
  matchId: string
  cycle: number
  innings: number
  over: number
  overLabel: string
  bucket: PredictionBucket
  points: number | null
  scoredAt: string | null
  createdAt: string
}

export type PredictionView = {
  matchId: string
  cycle: number
  upcomingOver: UpcomingOver | null
  buckets: Array<{ id: PredictionBucket; label: string; hint: string }>
  scoring: { correct: number; close: number }
  prediction: OverPrediction | null
}

export type MatchInfo = {
  id: string
  title: string
  venue: string
  teamA: string
  teamB: string
  teamAShort: string
  teamBShort: string
  oversPerInnings: number
  wicketsPerInnings: number
  cycle: number
  innings: number
  status: string
  simulationEnabled: boolean
  battingTeam: string
  bowlingTeam: string
  lastResult: string | null
}

export type LiveInfo = {
  matchId: string
  cycle: number
  innings: number
  over: number
  ballsInOver: number
  overDeliveries: number
  legalBalls: number
  runs: number
  wickets: number
  extras: number
  overs: string
  runRate: number
  target: number | null
  requiredRate: number | null
  striker: string
  nonStriker: string
  bowler: string
  battingTeam: string
  bowlingTeam: string
  upcomingOver: UpcomingOver | null
  simulationEnabled: boolean
  lastResult: string | null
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

export type BallScore = {
  runs: number
  wickets: number
  legalBalls: number
  overs: string
  target: number | null
}

export type Ball = {
  type: 'ball'
  matchId: string
  seq: number
  cycle: number
  innings: number
  over: number
  ballInOver: number
  legal: boolean
  runsBat: number
  extras: number
  extraType: string | null
  totalRuns: number
  runs: number
  isWicket: boolean
  wicketType: string | null
  batter: string
  nonStriker: string
  bowler: string
  label: string
  score: BallScore
  commentary: string | null
  commentaryEngine?: string
  createdAt: string
}

export type BallEvent = Ball & {
  live?: LiveInfo
  scorecard?: Scorecard
  progress?: MatchProgress | null
  emittedAt?: string
}

export type ProgressPoint = {
  runs: number
  wickets: number
  legalBalls: number
}

export type ProgressInnings = {
  innings: number
  battingTeam: string
  bowlingTeam: string
  runs: number
  wickets: number
  legalBalls: number
  overs: string
  runRate: number
  target: number | null
  completed: boolean
  points: ProgressPoint[]
}

export type ProgressComparison = {
  atBalls: number
  firstRuns: number
  firstWickets: number
  secondRuns: number
  secondWickets: number
  diff: number
}

export type MatchProgress = {
  matchId: string
  cycle: number
  currentInnings: number
  oversPerInnings: number
  totalBalls: number
  target: number | null
  innings: ProgressInnings[]
  comparison: ProgressComparison | null
}

export type LeaderboardEntry = {
  rank: number
  userId: string
  name: string
  points: number
  callsScored: number
  exactHits: number
  closeHits: number
}

export type ChatMessage = {
  id: number
  matchId?: string
  userId?: string
  userName: string
  text: string
  createdAt: string
}

export type MatchStateResponse = {
  type: 'state'
  serverTime: string
  match: MatchInfo
  live: LiveInfo
  upcomingOver: UpcomingOver | null
  scorecard: Scorecard
  recentBalls: Ball[]
  leaderboard: LeaderboardEntry[]
  progress?: MatchProgress | null
}

export type RoomInfo = {
  code: string
  name: string
  matchId: string
  hostId: string
  hostName: string
  memberCount: number
  capacity: number
  createdAt: string | null
  closed: boolean
}

export type RoomViewer = 'host' | 'member' | 'pending' | 'declined' | 'none' | 'anonymous'

export type RoomMember = {
  userId: string
  name: string
  role: 'host' | 'member'
  joinedAt: string | null
}

export type RoomJoinRequest = {
  id: number
  userId: string
  name: string
  status?: string
  createdAt: string | null
}

export type RoomMessage = {
  id: number
  userId: string
  userName: string
  text: string
  createdAt: string
}

export type RoomAccessResponse = {
  room: RoomInfo
  viewer: RoomViewer
  request?: RoomJoinRequest | null
  you?: { userId: string; role: 'host' | 'member' }
  members?: RoomMember[]
  messages?: RoomMessage[]
  requests?: RoomJoinRequest[]
  onlineUserIds?: string[]
}

export type RoomSummary = {
  code: string
  name: string
  hostName: string
  role: 'host' | 'member'
  memberCount: number
  pendingRequests: number
  createdAt: string | null
}

export type RoomListResponse = {
  rooms: RoomSummary[]
}

export type OverEndEvent = {
  type: 'over_end'
  matchId: string
  seq: number
  cycle: number
  innings: number
  over: number
  label: string
  runs: number
  question: string | null
  correctOption: string | null
  resultLabel: string | null
  scoredCount: number
  inningsEnded: boolean
}

export type InningsSummaryPayload = {
  cycle: number
  innings: number
  summary: string
  highlights: string[]
  engine: string
}

export type AskResponse = {
  answer: string
  engine: 'ai' | 'local'
  toolsUsed: string[]
  tookMs: number
}

export type ChatResponse = {
  message: ChatMessage
}

export type ArchiveInningsScore = {
  innings: number
  battingTeam: string
  battingTeamShort: string
  bowlingTeam: string
  runs: number
  wickets: number
  legalBalls: number
  overs: string
  extras: number
  runRate: number
  target: number | null
  completed: boolean
  summary: string | null
  highlights: string[]
  startedAt: string | null
  completedAt: string | null
}

export type OverSummary = {
  over: number
  runs: number
  legalBalls: number
  wickets: number
  deliveries: number
  cumulativeRuns: number
}

export type FallOfWicket = {
  seq: number
  label: string
  batter: string
  bowler: string
  wicketType: string
  score: number
  wickets: number
}

export type ArchiveInningsDetail = ArchiveInningsScore & {
  scorecard: Scorecard | null
  overByOver: OverSummary[]
  fallOfWickets: FallOfWicket[]
}

export type ArchiveGameSummary = {
  matchId: string
  gameNumber: number
  title: string
  venue: string
  teamA: string
  teamB: string
  teamAShort: string
  teamBShort: string
  startedAt: string | null
  completedAt: string | null
  result: string | null
  winner: string | null
  margin: string | null
  innings: ArchiveInningsScore[]
  hasScorecard: boolean
}

export type SeriesLedger = {
  gamesPlayed: number
  teamAWins: number
  teamBWins: number
  ties: number
  highestTotal: {
    team: string
    teamShort: string
    runs: number
    wickets: number
    legalBalls: number
    overs: string
    gameNumber: number
    innings: number
  } | null
  averageFirstInnings: number | null
  streak: { team: string | null; teamShort: string | null; length: number }
}

export type ArchiveResponse = {
  match: MatchInfo
  series: SeriesLedger
  games: ArchiveGameSummary[]
}

export type PlayerRole = 'Batter' | 'Bowler'
export type LiveRole = 'striker' | 'nonStriker' | 'bowler'

export type SquadPlayer = {
  name: string
  role: PlayerRole
  matches: number
  runs: number
  ballsFaced: number
  strikeRate: number
  fours: number
  sixes: number
  wickets: number
  ballsBowled: number
  overs: string
  economy: number
  liveRole: LiveRole | null
}

export type SquadTeam = {
  name: string
  short: string
  players: SquadPlayer[]
}

export type MatchSquadsResponse = {
  matchId: string
  gamesCovered: number
  firstGame: number | null
  lastGame: number | null
  teams: SquadTeam[]
}

export type PlayerBattingStats = {
  innings: number
  runs: number
  balls: number
  fours: number
  sixes: number
  fifties: number
  hundreds: number
  highest: number
  outs: number
  notOuts: number
  strikeRate: number
  average: number | null
}

export type PlayerBowlingStats = {
  innings: number
  balls: number
  overs: string
  runs: number
  wickets: number
  wides: number
  noBalls: number
  economy: number
  average: number | null
  strikeRate: number | null
  best: { wickets: number; runs: number } | null
  threeWicketHauls: number
}

export type PlayerInningsLog = {
  cycle: number
  innings: number
  runs: number
  balls: number
  fours: number
  sixes: number
  out: boolean
  strikeRate: number
}

export type PlayerSpellLog = {
  cycle: number
  innings: number
  balls: number
  runs: number
  wickets: number
  economy: number
}

export type PlayerStatsResponse = {
  name: string
  team: string
  teamShort: string
  role: PlayerRole
  liveRole: LiveRole | null
  matches: number
  gamesCovered: number
  firstGame: number | null
  lastGame: number | null
  batting: PlayerBattingStats | null
  bowling: PlayerBowlingStats | null
  recentBatting: PlayerInningsLog[]
  recentBowling: PlayerSpellLog[]
}

export type ScorecardInnings = {
  innings: number
  battingTeam: string
  battingTeamShort: string
  bowlingTeam: string
  bowlingTeamShort: string
  runs: number
  wickets: number
  legalBalls: number
  overs: string
  extras: number
  runRate: number
  target: number | null
  completed: boolean
  current: boolean
  scorecard: Scorecard
}

export type GameBallsResponse = {
  matchId: string
  cycle: number
  balls: Ball[]
}

export type MatchScorecardResponse = {
  matchId: string
  cycle: number
  currentInnings: number
  oversPerInnings: number
  wicketsPerInnings: number
  innings: ScorecardInnings[]
}

export type TopScorer = {
  name: string
  team: string
  runs: number
  balls: number
  fours: number
  sixes: number
  strikeRate: number
}

export type TopBowler = {
  name: string
  team: string
  wickets: number
  balls: number
  overs: string
  runs: number
  economy: number
}

export type PlayerOfMatch = {
  name: string
  team: string
  teamShort: string
  impact: number
  runs: number
  balls: number
  fours: number
  sixes: number
  wickets: number
  ballsBowled: number
  runsConceded: number
  economy: number | null
}

export type ArchiveGameDetail = Omit<ArchiveGameSummary, 'innings'> & {
  innings: ArchiveInningsDetail[]
  topScorers: TopScorer[]
  topBowlers: TopBowler[]
  playerOfTheMatch: PlayerOfMatch | null
  balls: Ball[]
  olderGame: number | null
  newerGame: number | null
}

export type ArchiveGameResponse = {
  match: MatchInfo
  game: ArchiveGameDetail
}
