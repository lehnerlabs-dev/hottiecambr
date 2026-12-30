import { nanoid } from 'nanoid'

function toSession(row) {
  if (!row) return undefined
  return {
    id: row.id,
    orderId: row.order_id,
    status: row.status,
    createdAt: row.created_at,
    startedAt: row.started_at,
    endedAt: row.ended_at,
    minutesTotal: row.minutes_total,
    minutesUsed: row.minutes_used,
  }
}

/**
 * Creates a session, generating its own id via nanoid. Starts `pending`.
 */
export function createSession(db, { orderId, minutesTotal }) {
  const id = nanoid()
  const createdAt = Math.floor(Date.now() / 1000)
  db.prepare(
    `INSERT INTO sessions (id, order_id, status, created_at, started_at, ended_at, minutes_total, minutes_used)
     VALUES (?, ?, 'pending', ?, NULL, NULL, ?, 0)`
  ).run(id, orderId, createdAt, minutesTotal)
  return toSession(db.prepare('SELECT * FROM sessions WHERE id = ?').get(id))
}

export function getSession(db, id) {
  return toSession(db.prepare('SELECT * FROM sessions WHERE id = ?').get(id))
}

/**
 * Sets status = 'active'. Does not touch started_at.
 * Defense in depth: never revives a session that has already ended — the
 * route layer (admin.js) is the primary guard and returns 409 for that case.
 */
export function activateSession(db, id) {
  db.prepare(`UPDATE sessions SET status = 'active' WHERE id = ? AND status != 'ended'`).run(id)
}

/**
 * Sets status = 'ended', ended_at = endedAt.
 */
export function endSession(db, id, endedAt) {
  db.prepare(`UPDATE sessions SET status = 'ended', ended_at = ? WHERE id = ?`).run(endedAt, id)
}
