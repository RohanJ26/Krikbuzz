import { buildApp } from './app.js'
import { config } from './config.js'

async function main() {
  const bundle = await buildApp()
  try {
    await bundle.app.listen({ port: config.port, host: config.host })
  } catch (err) {
    console.error(`[krikbuzz] failed to listen on ${config.host}:${config.port}:`, (err as Error).message)
    await bundle.close()
    process.exit(1)
  }
  console.log(
    `[krikbuzz] listening on http://localhost:${config.port} (ball every ${config.ballIntervalMs}ms, simulator ${
      bundle.simulator.isLeader() ? 'leader' : 'standby'
    })`,
  )

  let shuttingDown = false
  const shutdown = (signal: string) => {
    if (shuttingDown) return
    shuttingDown = true
    console.log(`[krikbuzz] ${signal} received, shutting down`)
    const forceExit = setTimeout(() => process.exit(1), 8000)
    forceExit.unref()
    bundle
      .close()
      .then(() => process.exit(0))
      .catch((err) => {
        console.error('[krikbuzz] shutdown error:', err)
        process.exit(1)
      })
  }
  process.on('SIGINT', () => shutdown('SIGINT'))
  process.on('SIGTERM', () => shutdown('SIGTERM'))
}

main().catch((err) => {
  console.error('[krikbuzz] fatal startup error:', err)
  process.exit(1)
})
