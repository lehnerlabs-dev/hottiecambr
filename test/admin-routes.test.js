import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildApp } from '../src/app.js'
import { openDb, runMigrations } from '../src/db/index.js'
import { getSession } from '../src/db/sessions.js'
import { getToken } from '../src/db/tokens.js'
import { verify } from '../src/auth/jwt.js'

function freshApp(overrides = {}) {
  const db = openDb(':memory:')
  runMigrations(db)
  const app = buildApp({
    db,
    adminToken: 'secret',
    jwtSecret: 'jwt-secret',
    baseUrl: 'http://localhost:3000',
    linkOpenTtlMin: 60,
    ...overrides,
  })
  return { app, db }
}

test('admin routes reject a missing admin token', async () => {
  const { app } = freshApp()
  const res = await app.inject({ method: 'POST', url: '/admin/sessions', payload: { minutesTotal: 15 } })
  assert.equal(res.statusCode, 401)
})

test('admin routes reject a wrong admin token', async () => {
  const { app } = freshApp()
  const res = await app.inject({
    method: 'POST', url: '/admin/sessions', headers: { 'x-admin-token': 'wrong' },
    payload: { minutesTotal: 15 },
  })
  assert.equal(res.statusCode, 401)
})

test('admin routes reject when adminToken config is undefined (fails closed, not open)', async () => {
  const { app } = freshApp({ adminToken: undefined })
  // No x-admin-token header sent at all.
  const res = await app.inject({ method: 'POST', url: '/admin/sessions', payload: { minutesTotal: 15 } })
  assert.equal(res.statusCode, 401)
})

test('admin routes reject when adminToken config is blank and header is also blank', async () => {
  const { app } = freshApp({ adminToken: '' })
  const res = await app.inject({
    method: 'POST', url: '/admin/sessions', headers: { 'x-admin-token': '' },
    payload: { minutesTotal: 15 },
  })
  assert.equal(res.statusCode, 401)
})

test('POST /admin/sessions rejects a missing or non-positive minutesTotal', async () => {
  const { app } = freshApp()
  const headers = { 'x-admin-token': 'secret' }
  const missing = await app.inject({ method: 'POST', url: '/admin/sessions', headers, payload: {} })
  assert.equal(missing.statusCode, 400)
  const zero = await app.inject({ method: 'POST', url: '/admin/sessions', headers, payload: { minutesTotal: 0 } })
  assert.equal(zero.statusCode, 400)
})

test('POST /admin/sessions creates a pending session', async () => {
  const { app } = freshApp()
  const res = await app.inject({
    method: 'POST', url: '/admin/sessions', headers: { 'x-admin-token': 'secret' },
    payload: { minutesTotal: 15 },
  })
  assert.equal(res.statusCode, 201)
  assert.equal(JSON.parse(res.payload).status, 'pending')
})

test('POST /admin/sessions/:id/link activates the session (not just returns a URL) and returns a viewer URL', async () => {
  const { app, db } = freshApp()
  const headers = { 'x-admin-token': 'secret' }
  const created = await app.inject({ method: 'POST', url: '/admin/sessions', headers, payload: { minutesTotal: 15 } })
  const { id } = JSON.parse(created.payload)
  const linked = await app.inject({ method: 'POST', url: `/admin/sessions/${id}/link`, headers })
  assert.equal(linked.statusCode, 201)
  const { url } = JSON.parse(linked.payload)
  assert.ok(url.startsWith('http://localhost:3000/viewer.html?t='))
  assert.equal(getSession(db, id).status, 'active')
})

test('POST /admin/sessions/:id/link 404s for a nonexistent session', async () => {
  const { app } = freshApp()
  const res = await app.inject({ method: 'POST', url: '/admin/sessions/nope/link', headers: { 'x-admin-token': 'secret' } })
  assert.equal(res.statusCode, 404)
})

test('POST /admin/sessions/:id/end ends an existing session and revokes its tokens', async () => {
  const { app, db } = freshApp()
  const headers = { 'x-admin-token': 'secret' }
  const created = await app.inject({ method: 'POST', url: '/admin/sessions', headers, payload: { minutesTotal: 15 } })
  const { id } = JSON.parse(created.payload)
  const linked = await app.inject({ method: 'POST', url: `/admin/sessions/${id}/link`, headers })
  const { url } = JSON.parse(linked.payload)
  const jwt = new URL(url).searchParams.get('t')
  const { jti } = verify(jwt, 'jwt-secret')
  const ended = await app.inject({ method: 'POST', url: `/admin/sessions/${id}/end`, headers })
  assert.equal(ended.statusCode, 200)
  assert.equal(getSession(db, id).status, 'ended')
  assert.equal(getToken(db, jti).revoked, 1)
})

test('POST /admin/sessions/:id/end 404s for a nonexistent session', async () => {
  const { app } = freshApp()
  const res = await app.inject({ method: 'POST', url: '/admin/sessions/nope/end', headers: { 'x-admin-token': 'secret' } })
  assert.equal(res.statusCode, 404)
})

test('POST /admin/sessions/:id/link 409s for an already-ended session and does not revive it', async () => {
  const { app, db } = freshApp()
  const headers = { 'x-admin-token': 'secret' }
  const created = await app.inject({ method: 'POST', url: '/admin/sessions', headers, payload: { minutesTotal: 15 } })
  const { id } = JSON.parse(created.payload)
  await app.inject({ method: 'POST', url: `/admin/sessions/${id}/link`, headers })
  await app.inject({ method: 'POST', url: `/admin/sessions/${id}/end`, headers })

  const relinked = await app.inject({ method: 'POST', url: `/admin/sessions/${id}/link`, headers })
  assert.equal(relinked.statusCode, 409)
  assert.equal(getSession(db, id).status, 'ended')
})
