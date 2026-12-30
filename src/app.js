import path from 'node:path'
import { fileURLToPath } from 'node:url'
import Fastify from 'fastify'
import fastifyStatic from '@fastify/static'
import adminRoutes from './routes/admin.js'
import sessionRoutes from './routes/session.js'

const publicDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public')

/**
 * Builds the Fastify app. Later tasks register more plugins on the returned
 * instance; `opts` is the extension point for dependencies (db, secrets, ...).
 */
export function buildApp(opts = {}) {
  const app = Fastify({ logger: opts.logger ?? false })

  app.register(fastifyStatic, { root: publicDir })

  app.register(adminRoutes, {
    prefix: '/admin',
    db: opts.db,
    adminToken: opts.adminToken,
    jwtSecret: opts.jwtSecret,
    baseUrl: opts.baseUrl,
    linkOpenTtlMin: opts.linkOpenTtlMin,
  })

  app.register(sessionRoutes, {
    prefix: '/session',
    db: opts.db,
    jwtSecret: opts.jwtSecret,
  })

  app.get('/health', async () => ({ ok: true }))

  return app
}
