// Vercel's Fastify entrypoint detection only accepts a file that imports Fastify itself;
// the app instance is assembled in server/app.ts and returned by buildApp().
import Fastify from 'fastify'
import { buildApp } from './server/app.js'

void Fastify

const bundle = await buildApp()
// Vercel's launcher owns the listening socket, so do not await listen() here.
bundle.app.listen({ port: 3000 }).catch((err: unknown) => {
  console.error('[krikbuzz] failed to start:', err)
})
