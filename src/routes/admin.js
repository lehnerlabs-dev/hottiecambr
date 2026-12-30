import crypto from 'node:crypto'
import { createSession, getSession, activateSession, endSession } from '../db/sessions.js'
import { createToken, revokeAllForSession } from '../db/tokens.js'
import { sign } from '../auth/jwt.js'

/**
 * Constant-time string comparison. Hashes both sides first (fixed-length
 * digests) so differing-length inputs never throw or leak length via timing.
 */
function safeEqual(a, b) {
  const hashA = crypto.createHash('sha256').update(String(a)).digest()
  const hashB = crypto.createHash('sha256').update(String(b)).digest()
  return crypto.timingSafeEqual(hashA, hashB)
}

/**
 * Admin plugin, registered at prefix /admin. Every route here requires a
 * matching x-admin-token header — set via the preHandler hook below.
 */
export default async function adminRoutes(fastify, opts) {
  fastify.addHook('preHandler', async (request, reply) => {
    const provided = request.headers['x-admin-token']
    // opts.adminToken must itself be a non-empty value — a missing/blank
    // config must never make this check pass (fail closed, not open).
    if (!opts.adminToken || !provided || !safeEqual(provided, opts.adminToken)) {
      return reply.code(401).send({ error: 'unauthorized' })
    }
  })

  fastify.post(
    '/sessions',
    {
      schema: {
        body: {
          type: 'object',
          required: ['minutesTotal'],
          properties: {
            minutesTotal: { type: 'integer', minimum: 1 },
            orderId: { type: ['string', 'null'] },
          },
        },
      },
    },
    async (request, reply) => {
      const { minutesTotal, orderId } = request.body
      const session = createSession(opts.db, { orderId: orderId ?? null, minutesTotal })
      return reply.code(201).send(session)
    }
  )

  fastify.post('/sessions/:id/link', async (request, reply) => {
    const { id } = request.params
    const session = getSession(opts.db, id)
    if (!session) {
      return reply.code(404).send({ error: 'not_found' })
    }
    if (session.status === 'ended') {
      return reply.code(409).send({ error: 'session_ended' })
    }

    activateSession(opts.db, id)

    const { token, jti, exp } = sign({ sessionId: id, role: 'viewer' }, opts.linkOpenTtlMin * 60, opts.jwtSecret)
    createToken(opts.db, { jti, sessionId: id, role: 'viewer', exp })

    return reply.code(201).send({ url: `${opts.baseUrl}/viewer.html?t=${token}` })
  })

  fastify.post('/sessions/:id/end', async (request, reply) => {
    const { id } = request.params
    const session = getSession(opts.db, id)
    if (!session) {
      return reply.code(404).send({ error: 'not_found' })
    }

    endSession(opts.db, id, Math.floor(Date.now() / 1000))
    revokeAllForSession(opts.db, id)

    return reply.send({ ok: true })
  })
}
