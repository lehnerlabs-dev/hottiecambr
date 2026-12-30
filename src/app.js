import path from 'node:path'
import { fileURLToPath } from 'node:url'
import Fastify from 'fastify'
import fastifyStatic from '@fastify/static'

const publicDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public')

/**
 * Builds the Fastify app. Later tasks register more plugins on the returned
 * instance; `opts` is the extension point for dependencies (db, secrets, ...).
 */
export function buildApp(opts = {}) {
  const app = Fastify({ logger: opts.logger ?? false })

  app.register(fastifyStatic, { root: publicDir })

  app.get('/health', async () => ({ ok: true }))

  return app
}
