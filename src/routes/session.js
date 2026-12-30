import { getToken, markConsumed } from '../db/tokens.js'
import { getSession } from '../db/sessions.js'
import { verify } from '../auth/jwt.js'

/**
 * Public session plugin, registered at prefix /session. No admin token
 * required — this is the endpoint viewer links call to (re)join a session.
 *
 * Reconnect rule (spec): a token is valid to use again as long as its
 * session is still 'active'. Rejection is driven by session status, not by
 * whether the token was used before — `markConsumed` only records the first
 * bind for auditing, it never gates later calls.
 */
export default async function sessionRoutes(fastify, opts) {
  fastify.post('/validate', async (request, reply) => {
    const { token } = request.body ?? {}

    let decoded
    try {
      decoded = verify(token, opts.jwtSecret)
    } catch {
      return reply.code(403).send({ error: 'invalid_or_expired' })
    }

    const dbToken = getToken(opts.db, decoded.jti)
    if (!dbToken || dbToken.revoked) {
      return reply.code(403).send({ error: 'revoked' })
    }

    const session = getSession(opts.db, decoded.sessionId)
    if (!session || session.status !== 'active') {
      return reply.code(403).send({ error: 'not_active' })
    }

    markConsumed(opts.db, decoded.jti, Math.floor(Date.now() / 1000))

    return reply.send({ ok: true, sessionId: session.id, minutesTotal: session.minutesTotal })
  })
}
