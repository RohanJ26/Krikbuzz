import fs from 'node:fs'
import path from 'node:path'

for (const file of ['.env.development.local', '.env.local', '.env']) {
  try {
    const filePath = path.resolve(process.cwd(), file)
    if (fs.existsSync(filePath)) process.loadEnvFile(filePath)
  } catch {
    // Missing or unreadable env files are fine; the platform may inject vars directly.
  }
}

function positiveInt(value: string | undefined, fallback: number): number {
  const parsed = Number(value)
  return Number.isFinite(parsed) && parsed >= 1 ? Math.floor(parsed) : fallback
}

export const config = {
  port: Number(process.env.PORT ?? 3000),
  host: process.env.HOST ?? '0.0.0.0',
  nodeEnv: process.env.NODE_ENV ?? 'development',
  databaseUrl: process.env.DATABASE_URL ?? '',
  redisUrl: process.env.REDIS_URL || undefined,
  authSecret: process.env.AUTH_SECRET || process.env.JWT_SECRET || 'krikbuzz-local-dev-secret-change-me',
  tokenTtlSeconds: 60 * 60 * 24 * 7,
  matchId: 'demo',
  ballIntervalMs: Math.max(1000, Number(process.env.SIM_INTERVAL_MS ?? 2500)),
  publicAppUrl: (process.env.PUBLIC_APP_URL || process.env.APP_URL || '').trim().replace(/\/+$/, ''),
  archiveBallCycles: positiveInt(process.env.ARCHIVE_BALL_CYCLES, 30),
  archiveGameLimit: positiveInt(process.env.ARCHIVE_GAME_LIMIT, 200),
  chatKeepMessages: positiveInt(process.env.CHAT_KEEP_MESSAGES, 500),
  roomRetentionHours: positiveInt(process.env.ROOM_RETENTION_HOURS, 48),
  adminEmail: (process.env.ADMIN_EMAIL || 'admin@krikbuzz.dev').toLowerCase(),
  adminPassword: process.env.ADMIN_PASSWORD || 'Admin@12345',
  adminName: process.env.ADMIN_NAME || 'Match Control',
  aiProvider: (process.env.AI_PROVIDER || 'auto').toLowerCase(),
  modelFast: process.env.AI_MODEL_FAST || '',
  modelAsk: process.env.AI_MODEL_ASK || '',
  chatWindowMs: 10_000,
  chatMaxMessages: 5,
  chatMaxLength: 400,
  askLimitPerMinute: 60,
  aiRetryMs: Number(process.env.AI_RETRY_MS ?? 5 * 60 * 1000),
  aiCommentaryTimeoutMs: Number(process.env.AI_COMMENTARY_TIMEOUT_MS ?? 2200),
}

export function assertProductionConfig() {
  if (!config.databaseUrl) {
    throw new Error('DATABASE_URL is required. Add it to your environment before starting Krikbuzz.')
  }
  if (config.nodeEnv === 'production' && config.authSecret.startsWith('krikbuzz-local-dev')) {
    throw new Error('AUTH_SECRET must be set to a long random string in production.')
  }
}
