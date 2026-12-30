import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildApp } from '../src/app.js'
import { openDb, runMigrations } from '../src/db/index.js'
import { createSession } from '../src/db/sessions.js'
import { createToken, revokeToken } from '../src/db/tokens.js'
import { sign } from '../src/auth/jwt.js'

const JWT_SECRET = 'jwt-secret'

function setup() {
  const db = openDb(':memory:')
  runMigrations(db)
  const app = buildApp({ db, adminToken: 'secret', jwtSecret: JWT_SECRET, baseUrl: 'http://localhost:3000', linkOpenTtlMin: 60 })
  return { app, db }
}

function activeSessionWithToken(db, overrides = {}) {
  const session = createSession(db, { orderId: null, minutesTotal: 15 })
  const ttl = overrides.ttlSeconds ?? 3600
  const { token, jti, exp } = sign({ sessionId: session.id, role: 'viewer' }, ttl, JWT_SECRET)
  createToken(db, { jti, sessionId: session.id, role: 'viewer', exp })
  if (overrides.activate !== false) {
    // directly set active via the sessions module, mirroring what /link would do
    db.prepare("UPDATE sessions SET status = 'active' WHERE id = ?").run(session.id)
  }
  return { session, token, jti }
}

test('validate succeeds for a fresh token on an active session', async () => {
  const { app, db } = setup()
  const { token } = activeSessionWithToken(db)
  const res = await app.inject({ method: 'POST', url: '/session/validate', payload: { token } })
  assert.equal(res.statusCode, 200)
  assert.equal(JSON.parse(res.payload).ok, true)
})

test('validate rejects an expired token', async () => {
  const { app, db } = setup()
  const { token } = activeSessionWithToken(db, { ttlSeconds: -1 })
  const res = await app.inject({ method: 'POST', url: '/session/validate', payload: { token } })
  assert.equal(res.statusCode, 403)
})

test('validate rejects a revoked token', async () => {
  const { app, db } = setup()
  const { token, jti } = activeSessionWithToken(db)
  revokeToken(db, jti)
  const res = await app.inject({ method: 'POST', url: '/session/validate', payload: { token } })
  assert.equal(res.statusCode, 403)
})

test('validate rejects a token for a session that is not active (still pending)', async () => {
  const { app, db } = setup()
  const { token } = activeSessionWithToken(db, { activate: false })
  const res = await app.inject({ method: 'POST', url: '/session/validate', payload: { token } })
  assert.equal(res.statusCode, 403)
})

test('validate rejects a well-formed token whose session no longer exists', async () => {
  const { app, db } = setup()
  const { token, jti } = sign({ sessionId: 'does-not-exist', role: 'viewer' }, 3600, JWT_SECRET)
  createToken(db, { jti, sessionId: 'does-not-exist', role: 'viewer', exp: Math.floor(Date.now() / 1000) + 3600 })
  const res = await app.inject({ method: 'POST', url: '/session/validate', payload: { token } })
  assert.equal(res.statusCode, 403)
})

test('reconnect: the same valid token validates twice while the session stays active', async () => {
  const { app, db } = setup()
  const { token } = activeSessionWithToken(db)
  const first = await app.inject({ method: 'POST', url: '/session/validate', payload: { token } })
  const second = await app.inject({ method: 'POST', url: '/session/validate', payload: { token } })
  assert.equal(first.statusCode, 200)
  assert.equal(second.statusCode, 200)
})
