export type Team = {
  name: string
  short: string
  batters: string[]
  bowlers: string[]
}

export const METEORS: Team = {
  name: 'Mumbai Meteors',
  short: 'MM',
  batters: ['Aarav Mehta', 'Rohan Iyer', 'Kabir Shah', 'Dev Malhotra', 'Arjun Nair', 'Vikram Rao', 'Ishaan Kapoor'],
  bowlers: ['Zaid Khan', 'Neel Verma', 'Omkar Patil', 'Farhan Ali', 'Yash Thakur'],
}

export const CHARGERS: Team = {
  name: 'Chennai Chargers',
  short: 'CC',
  batters: ['Karthik Menon', 'Aditya Pillai', 'Surya Raman', 'Rahul Varma', 'Naveen Kumar', 'Ashwin Das', 'Pranav Joshi'],
  bowlers: ['Lakshan Roy', 'Manav Desai', 'Tejas Naik', 'Imran Sheikh', 'Nitin Reddy'],
}

export const TEAMS: Record<string, Team> = {
  [METEORS.name]: METEORS,
  [CHARGERS.name]: CHARGERS,
}

export const DEMO_MATCH = {
  id: 'demo',
  title: 'Meteors vs Chargers',
  venue: 'Wankhede floodlights',
  teamA: METEORS.name,
  teamB: CHARGERS.name,
  oversPerInnings: 5,
  wicketsPerInnings: 5,
}

export function teamByName(name: string): Team {
  const team = TEAMS[name]
  if (!team) throw new Error(`Unknown team: ${name}`)
  return team
}

export function teamShort(name: string): string {
  return TEAMS[name]?.short ?? name.slice(0, 2).toUpperCase()
}

export function battingTeamName(match: { team_a: string; team_b: string; innings: number }): string {
  return match.innings === 1 ? match.team_a : match.team_b
}

export function bowlingTeamName(match: { team_a: string; team_b: string; innings: number }): string {
  return match.innings === 1 ? match.team_b : match.team_a
}
