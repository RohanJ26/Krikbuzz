import pg from 'pg'
import { config } from './config.js'
import { LEGACY_MIGRATION_SQL, POST_MIGRATION_SQL, SCHEMA_SQL } from './schema.js'

const { Pool } = pg
pg.types.setTypeParser(20, (value) => Number(value))
let pool: pg.Pool | null = null

export function getPool(): pg.Pool {
  if (!pool) {
    pool = new Pool({
      connectionString: config.databaseUrl,
      max: Number(process.env.PG_POOL_MAX ?? 8),
      idleTimeoutMillis: 20_000,
      connectionTimeoutMillis: 10_000,
    })
    pool.on('error', (err) => console.error('[db] idle client error:', err.message))
  }
  return pool
}

export type DbClient = pg.Pool | pg.PoolClient

export async function query<T extends pg.QueryResultRow = pg.QueryResultRow>(
  text: string,
  params: unknown[] = [],
  client?: DbClient,
): Promise<T[]> {
  const runner = client ?? getPool()
  const result = await runner.query<T>(text, params)
  return result.rows
}

export async function first<T extends pg.QueryResultRow = pg.QueryResultRow>(
  text: string,
  params: unknown[] = [],
  client?: DbClient,
): Promise<T | null> {
  const rows = await query<T>(text, params, client)
  return rows[0] ?? null
}

export async function tx<T>(fn: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await getPool().connect()
  try {
    await client.query('BEGIN')
    const result = await fn(client)
    await client.query('COMMIT')
    return result
  } catch (err) {
    try {
      await client.query('ROLLBACK')
    } catch {
      // Ignore rollback errors; the original error is more useful.
    }
    throw err
  } finally {
    client.release()
  }
}

export async function advisoryLock(client: pg.PoolClient, key: string): Promise<void> {
  await client.query('SELECT pg_advisory_xact_lock(hashtext($1)::bigint)', [key])
}

export async function migrate(): Promise<void> {
  const pool = getPool()
  await pool.query(LEGACY_MIGRATION_SQL)
  await pool.query(SCHEMA_SQL)
  await pool.query(POST_MIGRATION_SQL)
}

export async function closePool(): Promise<void> {
  if (pool) {
    const current = pool
    pool = null
    await current.end()
  }
}
