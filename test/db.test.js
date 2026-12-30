// test/db.test.js
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { openDb, runMigrations } from '../src/db/index.js'
import { createSession, getSession, activateSession, endSession } from '../src/db/sessions.js'
import { createToken, getToken, markConsumed, revokeToken, revokeAllForSession } from '../src/db/tokens.js'
import { createOrder, markOrderPaid, getOrder } from '../src/db/orders.js'

function freshDb() {
  const db = openDb(':memory:')
  runMigrations(db)
  return db
}

test('running migrations twice does not throw', () => {
  const db = freshDb()
  assert.doesNotThrow(() => runMigrations(db))
})

test('createSession then getSession round-trips, starts pending', () => {
  const db = freshDb()
  const session = createSession(db, { orderId: null, minutesTotal: 15 })
  assert.equal(session.status, 'pending')
  assert.equal(session.minutesTotal, 15)
  assert.equal(getSession(db, session.id).id, session.id)
})

test('createSession stores created_at in seconds, not milliseconds', () => {
  const db = freshDb()
  const nowSeconds = Math.floor(Date.now() / 1000)
  const session = createSession(db, { orderId: null, minutesTotal: 15 })
  assert.ok(Math.abs(session.createdAt - nowSeconds) < 5, `expected ~${nowSeconds}, got ${session.createdAt}`)
})

test('activateSession sets status active without touching started_at', () => {
  const db = freshDb()
  const session = createSession(db, { orderId: null, minutesTotal: 15 })
  activateSession(db, session.id)
  const updated = getSession(db, session.id)
  assert.equal(updated.status, 'active')
  assert.equal(updated.startedAt, null)
})

test('endSession sets status ended and ended_at', () => {
  const db = freshDb()
  const session = createSession(db, { orderId: null, minutesTotal: 15 })
  endSession(db, session.id, 12345)
  const updated = getSession(db, session.id)
  assert.equal(updated.status, 'ended')
  assert.equal(updated.endedAt, 12345)
})

test('markConsumed only sets consumedAt on first call (first bind wins)', () => {
  const db = freshDb()
  const session = createSession(db, { orderId: null, minutesTotal: 15 })
  createToken(db, { jti: 'abc', sessionId: session.id, role: 'viewer', exp: 9999999999 })
  markConsumed(db, 'abc', 1000)
  markConsumed(db, 'abc', 2000)
  assert.equal(getToken(db, 'abc').consumedAt, 1000)
})

test('revokeAllForSession revokes every token for that session only', () => {
  const db = freshDb()
  const s1 = createSession(db, { orderId: null, minutesTotal: 15 })
  const s2 = createSession(db, { orderId: null, minutesTotal: 15 })
  createToken(db, { jti: 't1', sessionId: s1.id, role: 'viewer', exp: 9999999999 })
  createToken(db, { jti: 't2', sessionId: s2.id, role: 'viewer', exp: 9999999999 })
  revokeAllForSession(db, s1.id)
  assert.equal(getToken(db, 't1').revoked, 1)
  assert.equal(getToken(db, 't2').revoked, 0)
})

test('createOrder then markOrderPaid round-trips', () => {
  const db = freshDb()
  const order = createOrder(db, { pspId: null, amountCents: 5000 })
  assert.equal(order.status, 'pending')
  markOrderPaid(db, order.id, 42)
  const updated = getOrder(db, order.id)
  assert.equal(updated.status, 'paid')
  assert.equal(updated.paidAt, 42)
})

test('createOrder stores created_at in seconds, not milliseconds', () => {
  const db = freshDb()
  const nowSeconds = Math.floor(Date.now() / 1000)
  const order = createOrder(db, { pspId: null, amountCents: 5000 })
  assert.ok(Math.abs(order.createdAt - nowSeconds) < 5, `expected ~${nowSeconds}, got ${order.createdAt}`)
})

test('activateSession does not revive an already-ended session (defense in depth)', () => {
  const db = freshDb()
  const session = createSession(db, { orderId: null, minutesTotal: 15 })
  endSession(db, session.id, 12345)
  activateSession(db, session.id)
  assert.equal(getSession(db, session.id).status, 'ended')
})
