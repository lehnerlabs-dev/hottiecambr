import { nanoid } from 'nanoid'

function toOrder(row) {
  if (!row) return undefined
  return {
    id: row.id,
    pspId: row.psp_id,
    amountCents: row.amount_cents,
    status: row.status,
    createdAt: row.created_at,
    paidAt: row.paid_at,
  }
}

/**
 * Creates an order, generating its own id via nanoid. Starts `pending`.
 */
export function createOrder(db, { pspId, amountCents }) {
  const id = nanoid()
  const createdAt = Math.floor(Date.now() / 1000)
  db.prepare(
    `INSERT INTO orders (id, psp_id, amount_cents, status, created_at, paid_at)
     VALUES (?, ?, ?, 'pending', ?, NULL)`
  ).run(id, pspId, amountCents, createdAt)
  return toOrder(db.prepare('SELECT * FROM orders WHERE id = ?').get(id))
}

export function markOrderPaid(db, id, paidAt) {
  db.prepare(`UPDATE orders SET status = 'paid', paid_at = ? WHERE id = ?`).run(paidAt, id)
}

export function getOrder(db, id) {
  return toOrder(db.prepare('SELECT * FROM orders WHERE id = ?').get(id))
}
