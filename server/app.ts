import fs from 'node:fs'
import path from 'node:path'
import fastifyStatic from '@fastify/static'
import Fastify, { type FastifyInstance } from 'fastify'
import { createBus, type EventBus } from './bus.js'
import { assertProductionConfig, config } from './config.js'
import { closePool } from './db.js'
import { closeRedis, initRedis } from './redis.js'
import { registerRoutes, HttpError } from './routes.js'
import { runRetentionSweep } from './retention.js'
import { seedDatabase } from './seed.js'
import { createSimulator, type Simulator } from './simulator.js'
import { WsHub } from './ws.js'

export type AppBundle = {
  app: FastifyInstance
  bus: EventBus
  hub: WsHub
  simulator: Simulator
  close: () => Promise<void>
}

export async function buildApp(
  options: { startSimulator?: boolean; localStep?: boolean } = {},
): Promise<AppBundle> {
  assertProductionConfig()
  const seededMatch = await seedDatabase()
  await runRetentionSweep(seededMatch.id, seededMatch.cycle)

  const app = Fastify({ logger: false, trustProxy: true, bodyLimit: 64 * 1024 })

  app.addHook('onRequest', async (req, reply) => {
    reply.header('Access-Control-Allow-Origin', '*')
    reply.header('Access-Control-Allow-Headers', 'Content-Type, Authorization')
    reply.header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
    reply.header('X-Content-Type-Options', 'nosniff')
    reply.header('Referrer-Policy', 'strict-origin-when-cross-origin')
    reply.header('X-Frame-Options', 'SAMEORIGIN')
    reply.header('Permissions-Policy', 'camera=(), microphone=(), geolocation=()')
    reply.header(
      'Content-Security-Policy-Report-Only',
      "default-src 'self'; img-src 'self' data:; style-src 'self' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; script-src 'self'; connect-src 'self' ws: wss:",
    )
    if (req.method === 'OPTIONS') {
      return reply.code(204).send()
    }
  })

  app.setErrorHandler((error, req, reply) => {
    const statusCode = typeof (error as { statusCode?: unknown }).statusCode === 'number'
      ? (error as { statusCode: number }).statusCode
      : 500
    if (statusCode >= 500) {
      console.error(`[http] ${req.method} ${req.url} failed:`, (error as Error).stack ?? error)
      return reply.code(500).send({ error: 'Internal server error', code: 'INTERNAL' })
    }
    const payload: Record<string, unknown> = { error: (error as Error).message || 'Request failed' }
    if (error instanceof HttpError) {
      if (error.code) payload.code = error.code
      if (error.extra) Object.assign(payload, error.extra)
    } else if ((error as { code?: string }).code) {
      payload.code = (error as { code?: string }).code
    }
    return reply.code(statusCode).send(payload)
  })

  const redis = await initRedis()
  const bus = await createBus(redis)
  const hub = new WsHub(bus)
  await hub.start(app.server)
  const simulator = createSimulator(bus, config.matchId, { localStep: options.localStep })
  registerRoutes(app, { bus, simulator })

  const distDir = path.resolve(process.cwd(), 'web/dist')
  const indexFile = path.join(distDir, 'index.html')
  const hasDist = fs.existsSync(indexFile)
  if (hasDist) {
    await app.register(fastifyStatic, {
      root: distDir,
      prefix: '/',
      wildcard: true,
      cacheControl: false,
      setHeaders(res, filePath) {
        // Hashed assets can be cached for a year, but the HTML shell must
        // always revalidate so a fresh build shows up on the next reload.
        if (filePath.endsWith('.html')) res.header('Cache-Control', 'no-cache')
        else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
          res.header('Cache-Control', 'public, max-age=31536000, immutable')
        }
      },
    })
  }

  app.setNotFoundHandler((req, reply) => {
    const pathname = req.url.split('?')[0]
    if (pathname.startsWith('/api') || pathname.startsWith('/ws')) {
      return reply.code(404).send({ error: 'Not found', code: 'NOT_FOUND' })
    }
    const wantsPage = req.method === 'GET' && !path.extname(pathname)
    if (wantsPage && hasDist) {
      reply.header('Cache-Control', 'no-cache')
      return reply.type('text/html; charset=utf-8').sendFile('index.html')
    }
    if (wantsPage && !hasDist) {
      return reply
        .code(503)
        .type('text/plain; charset=utf-8')
        .send('Krikbuzz UI bundle is not built yet. Run `pnpm build:web` and reload.')
    }
    return reply.code(404).send({ error: 'Not found', code: 'NOT_FOUND' })
  })

  if (options.startSimulator !== false) simulator.start()

  let resourcesClosed = false
  const releaseResources = async () => {
    if (resourcesClosed) return
    resourcesClosed = true
    await simulator.stop().catch((err) => console.error('[shutdown] simulator:', (err as Error).message))
    await hub.close().catch((err) => console.error('[shutdown] ws hub:', (err as Error).message))
    await bus.close().catch((err) => console.error('[shutdown] bus:', (err as Error).message))
    await closeRedis().catch((err) => console.error('[shutdown] redis:', (err as Error).message))
    await closePool().catch((err) => console.error('[shutdown] db pool:', (err as Error).message))
  }
  app.addHook('onClose', async () => {
    await releaseResources()
  })

  const close = async () => {
    // Tear down websockets and timers before Fastify waits for the HTTP server.
    await simulator.stop().catch(() => undefined)
    await hub.close().catch(() => undefined)
    await app.close().catch(() => undefined)
    await releaseResources()
  }

  return { app, bus, hub, simulator, close }
}

export function isProduction(): boolean {
  return config.nodeEnv === 'production'
}
