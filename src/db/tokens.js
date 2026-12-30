function toToken(row) {
  if (!row) return undefined
  return {
    jti: row.jti,
    sessionId: row.session_id,
    role: row.role,
    exp: row.exp,
    revoked: row.revoked,
    consumedAt: row.consumed_at,
  }
}

export function createToken(db, { jti, sessionId, role, exp }) {
  db.prepare(
    `INSERT INTO join_tokens (jti, session_id, role, exp, revoked, consumed_at)
     VALUES (?, ?, ?, ?, 0, NULL)`
  ).run(jti, sessionId, role, exp)
}

export function getToken(db, jti) {
  return toToken(db.prepare('SELECT * FROM join_tokens WHERE jti = ?').get(jti))
}

/**
 * Sets consumed_at only if currently NULL (first bind wins; later calls are no-ops).
 */
export function markConsumed(db, jti, consumedAt) {
  db.prepare(
    `UPDATE join_tokens SET consumed_at = ? WHERE jti = ? AND consumed_at IS NULL`
  ).run(consumedAt, jti)
}

export function revokeToken(db, jti) {
  db.prepare(`UPDATE join_tokens SET revoked = 1 WHERE jti = ?`).run(jti)
}

export function revokeAllForSession(db, sessionId) {
  db.prepare(`UPDATE join_tokens SET revoked = 1 WHERE session_id = ?`).run(sessionId)
}
