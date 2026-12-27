import { config } from './config.js'
import { hashPassword } from './auth.js'
import { first, migrate, query } from './db.js'
import { DEMO_MATCH, METEORS, CHARGERS, battingTeamName, bowlingTeamName } from './teams.js'
import type { MatchRow } from './types.js'

export async function seedDatabase(): Promise<MatchRow> {
  await migrate()

  const admin = await first<{ id: string; role: string }>('SELECT id, role FROM users WHERE email = $1', [
    config.adminEmail,
  ])
  if (!admin) {
    await query(
      `INSERT INTO users (email, name, password_hash, role) VALUES ($1, $2, $3, 'admin')
       ON CONFLICT (email) DO NOTHING`,
      [config.adminEmail, config.adminName, hashPassword(config.adminPassword)],
    )
  } else if (admin.role !== 'admin') {
    await query(`UPDATE users SET role = 'admin' WHERE id = $1`, [admin.id])
  }

  await query(
    `INSERT INTO matches (
       id, title, venue, team_a, team_b, overs_per_innings, wickets_per_innings,
       striker, non_striker, next_batter_index, simulation_enabled
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 2, true)
     ON CONFLICT (id) DO NOTHING`,
    [
      DEMO_MATCH.id,
      DEMO_MATCH.title,
      DEMO_MATCH.venue,
      DEMO_MATCH.teamA,
      DEMO_MATCH.teamB,
      DEMO_MATCH.oversPerInnings,
      DEMO_MATCH.wicketsPerInnings,
      METEORS.batters[0],
      METEORS.batters[1],
    ],
  )

  const match = await first<MatchRow>('SELECT * FROM matches WHERE id = $1', [DEMO_MATCH.id])
  if (!match) throw new Error('Failed to seed demo match')

  if (!match.striker || !match.non_striker) {
    const batting = battingTeamName(match) === METEORS.name ? METEORS : CHARGERS
    await query(
      `UPDATE matches SET striker = $2, non_striker = $3, next_batter_index = $4 WHERE id = $1`,
      [match.id, batting.batters[0], batting.batters[1], 2],
    )
  }

  await query(
    `INSERT INTO innings (match_id, cycle, innings, batting_team, bowling_team, target, runs, wickets, legal_balls, extras)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
     ON CONFLICT (match_id, cycle, innings) DO NOTHING`,
    [
      match.id,
      match.cycle,
      match.innings,
      battingTeamName(match),
      bowlingTeamName(match),
      match.target,
      match.runs,
      match.wickets,
      match.legal_balls,
      match.extras,
    ],
  )

  return (await first<MatchRow>('SELECT * FROM matches WHERE id = $1', [DEMO_MATCH.id])) ?? match
}
