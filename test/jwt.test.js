// test/jwt.test.js
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sign, verify } from '../src/auth/jwt.js'

const SECRET = 'test-secret'

test('sign then verify round-trips the payload', () => {
  const { token } = sign({ sessionId: 's1', role: 'viewer' }, 60, SECRET)
  const decoded = verify(token, SECRET)
  assert.equal(decoded.sessionId, 's1')
  assert.equal(decoded.role, 'viewer')
  assert.ok(decoded.jti)
})

test('verify throws on an expired token', () => {
  const { token } = sign({ sessionId: 's1', role: 'viewer' }, -1, SECRET)
  assert.throws(() => verify(token, SECRET))
})

test('verify throws on a tampered token', () => {
  const { token } = sign({ sessionId: 's1', role: 'viewer' }, 60, SECRET)
  assert.throws(() => verify(token + 'x', SECRET))
})

test('verify throws when the secret does not match', () => {
  const { token } = sign({ sessionId: 's1', role: 'viewer' }, 60, SECRET)
  assert.throws(() => verify(token, 'wrong-secret'))
})
