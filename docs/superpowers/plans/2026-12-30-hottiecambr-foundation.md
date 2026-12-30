# hottiecambr Foundation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the backend session/token/order lifecycle — createable sessions, signed single-reconnect viewer links, and admin-token-gated management — fully exercisable over HTTP, with no video, no UI polish, and no payment integration yet.

**Architecture:** A single Fastify app (`src/app.js`) built via a `buildApp(opts)` factory for testability (Fastify's `.inject()`, no server binding needed in tests), backed by one SQLite file via `better-sqlite3`. Three Fastify plugins: static file serving (Phase 1), admin-token-gated session/order management (Phase 3a), and a public token-validation endpoint (Phase 3b) implementing the design doc's relaxed reconnect rule. All IDs via `nanoid`; all tokens via `jsonwebtoken` (HS256).

**Tech Stack:** Node.js LTS (ESM), Fastify, `@fastify/static`, `better-sqlite3`, `jsonwebtoken`, `dotenv`, `nanoid`. Tests via Node's built-in `node:test` + `node:assert/strict` — no test framework dependency.

**Spec:** `docs/superpowers/specs/2026-12-30-hottiecambr-design.md`

## Global Constraints

- Runtime: Node.js LTS, ESM modules (`"type": "module"` in `package.json`), `"engines": { "node": ">=20" }`.
- Backend: Fastify. Only `@fastify/static` is needed for this plan — `@fastify/websocket` and `@fastify/helmet` arrive in later plans (signaling phase, hardening phase), do not install them here.
- DB: SQLite via `better-sqlite3`, single file at `data/beta.db` (gitignored), migrations idempotent (`CREATE TABLE IF NOT EXISTS`).
- Schema (exact, from spec): `sessions(id, order_id, status, created_at, started_at, ended_at, minutes_total, minutes_used)`, `join_tokens(jti, session_id, role, exp, revoked, consumed_at)`, `orders(id, psp_id, amount_cents, status, created_at, paid_at)`.
- Token: JWT HS256 via `jsonwebtoken`, claims `jti`, `exp`, `sessionId`, `role`.
- No user accounts anywhere. Admin/performer auth is one `ADMIN_TOKEN` secret compared against the `x-admin-token` header — never a login flow.
- The server is the only source of truth for session status and token validity; nothing here trusts client-supplied state.
- Reconnect rule (spec, settled in brainstorming): a viewer's link is valid to reconnect with as long as `sessions.status === 'active'` — rejection is driven by session status, not by a one-shot "already used" flag. `consumed_at` records first bind for auditing only.
- `.env` keys this plan introduces: `PORT`, `BASE_URL`, `ADMIN_TOKEN`, `JWT_SECRET`, `LINK_OPEN_TTL_MIN`, `DB_PATH`.
- `sessions.status` lifecycle for this plan: `pending` (created, no link yet) → `active` (a viewer link has been generated — this is the "joinable" state, independent of `started_at`) → `ended` (admin ended it, or a later plan's timer ends it). `started_at` stays `NULL` in this plan — it's set by the signaling phase when a WebRTC connection actually reaches `connected`, which doesn't exist yet.

## Review Focus

- Missing/invalid request body on `POST /admin/sessions` (e.g. `minutesTotal` absent, zero, or negative) should 400, not create a broken session or 500. (Task 4)
- A wrong (not merely missing) `x-admin-token` value must 401 exactly like a missing one — a near-miss header shouldn't slip through. (Task 4)
- `POST /session/validate` with a syntactically valid, correctly-signed token whose `sessionId` no longer exists (DB reset, stale link) must 403, not crash on an undefined session. (Task 5)
- `POST /admin/sessions/:id/end` for a nonexistent `id` must 404, not silently no-op or crash. (Task 4)
- The same valid token validated twice while the session is still `active` must succeed both times (200/200) — this is the actual regression test for the design doc's relaxed reconnect rule, not the old strict single-use rule. (Task 5)

---

## File Structure

```
hottiecambr/
  package.json
  .env.example
  .gitignore
  README.md
  IDEAS.md
  src/
    app.js           # buildApp(opts) factory
    index.js         # entry point: reads env, opens db, calls buildApp().listen()
    db/
      index.js       # openDb(path), runMigrations(db)
      sessions.js     # createSession, getSession, activateSession, endSession
      tokens.js       # createToken, getToken, markConsumed, revokeToken, revokeAllForSession
      orders.js       # createOrder, markOrderPaid, getOrder
    auth/
      jwt.js          # sign(payload, ttlSeconds, secret), verify(token, secret)
    routes/
      admin.js        # Fastify plugin, prefix /admin, x-admin-token gated
      session.js      # Fastify plugin, prefix /session, public
  migrations/
    001_init.sql
  public/
    performer.html    # placeholder stub, filled in by a later plan
    viewer.html        # placeholder stub, filled in by a later plan
    admin.html         # placeholder stub, filled in by a later plan
    js/
      rtc.js           # placeholder stub, filled in by a later plan
  test/
    app.test.js
    db.test.js
    jwt.test.js
    admin-routes.test.js
    session-validate.test.js
```

---

### Task 1: Project skeleton

**Files:**
- Create: `package.json`, `.env.example`, `.gitignore`, `README.md`, `IDEAS.md`
- Create: `src/app.js`, `src/index.js`
- Create: `public/performer.html`, `public/viewer.html`, `public/admin.html`, `public/js/rtc.js` (stubs)
- Test: `test/app.test.js`

**Interfaces:**
- Produces: `buildApp(opts = {}): FastifyInstance` — registers `@fastify/static` for `public/` and `GET /health`. Later tasks modify this same file to register more plugins; they do not replace this signature.

- [ ] **Step 1: Write the failing test**

```js
// test/app.test.js
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildApp } from '../src/app.js'

test('GET /health returns ok', async () => {
  const app = buildApp()
  const res = await app.inject({ method: 'GET', url: '/health' })
  assert.equal(res.statusCode, 200)
  assert.deepEqual(JSON.parse(res.payload), { ok: true })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test test/app.test.js`
Expected: FAIL (cannot find module `../src/app.js`)

- [ ] **Step 3: Scaffold the project and implement `buildApp`**

Run `npm init -y`, set `"type": "module"` and `"engines": {"node": ">=20"}` in `package.json`, add a `"test": "node --test"` script, then:
`npm install fastify @fastify/static better-sqlite3 jsonwebtoken dotenv nanoid`

`.gitignore`: `node_modules/`, `data/`, `.env`.

`.env.example`: `PORT=3000`, `BASE_URL=http://localhost:3000`, `ADMIN_TOKEN=`, `JWT_SECRET=`, `LINK_OPEN_TTL_MIN=60`, `DB_PATH=./data/beta.db`.

Implement `buildApp(opts = {})` in `src/app.js`: create a Fastify instance, register `@fastify/static` with `root` pointing at the `public/` directory (resolve via `fileURLToPath(import.meta.url)`, do not hardcode an absolute path), add `GET /health` returning `{ ok: true }`, and return the instance.

`src/index.js`: `import 'dotenv/config'`, open the DB (stub this call for now — Task 2 provides `openDb`/`runMigrations`; leave a `// TODO: wire up db in Task 2` comment), call `buildApp({...}).listen({ port: Number(process.env.PORT || 3000), host: '0.0.0.0' })`.

Create the four `public/` stub files as minimal placeholders (`<!doctype html><!-- filled in by a later plan -->` for the three `.html` files, `// filled in by a later plan` for `rtc.js`).

`README.md`: a few lines — what hottiecambr is, how to run (`npm install`, copy `.env.example` to `.env`, `npm start`), link back to the design doc.

`IDEAS.md`: empty with a one-line header, per the spec's "anything out of scope goes here" convention.

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test test/app.test.js`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add package.json package-lock.json .env.example .gitignore README.md IDEAS.md src/app.js src/index.js public/ test/app.test.js
git commit -m "skeleton: fastify app serving public/, /health"
```

---

### Task 2: SQLite schema and DB access layer

**Files:**
- Create: `migrations/001_init.sql`
- Create: `src/db/index.js`, `src/db/sessions.js`, `src/db/tokens.js`, `src/db/orders.js`
- Test: `test/db.test.js`

**Interfaces:**
- Consumes: nothing from Task 1.
- Produces (used by Tasks 4 and 5 exactly as named):
  - `openDb(path: string): Database` — opens (or creates) a `better-sqlite3` database at `path`. Pass `:memory:` in tests.
  - `runMigrations(db: Database): void` — idempotent, safe to call every process start.
  - `createSession(db, { orderId: string | null, minutesTotal: number }): Session` where `Session = { id, orderId, status: 'pending', createdAt, startedAt: null, endedAt: null, minutesTotal, minutesUsed: 0 }`. Generates its own `id` via `nanoid`.
  - `getSession(db, id: string): Session | undefined`
  - `activateSession(db, id: string): void` — sets `status = 'active'`. Does not touch `started_at`.
  - `endSession(db, id: string, endedAt: number): void` — sets `status = 'ended'`, `ended_at = endedAt`.
  - `createToken(db, { jti: string, sessionId: string, role: string, exp: number }): void`
  - `getToken(db, jti: string): Token | undefined` where `Token = { jti, sessionId, role, exp, revoked, consumedAt }`
  - `markConsumed(db, jti: string, consumedAt: number): void` — sets `consumed_at` only if currently `NULL` (first bind wins; later calls are no-ops).
  - `revokeToken(db, jti: string): void`
  - `revokeAllForSession(db, sessionId: string): void`
  - `createOrder(db, { pspId: string | null, amountCents: number }): Order` where `Order = { id, pspId, amountCents, status: 'pending', createdAt, paidAt: null }`. Generates its own `id` via `nanoid`.
  - `markOrderPaid(db, id: string, paidAt: number): void`
  - `getOrder(db, id: string): Order | undefined`

- [ ] **Step 1: Write the failing tests**

```js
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
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test test/db.test.js`
Expected: FAIL (cannot find module `../src/db/index.js`)

- [ ] **Step 3: Implement the schema and DB modules**

`migrations/001_init.sql`: the three `CREATE TABLE IF NOT EXISTS` statements for `sessions`, `join_tokens`, `orders`, exactly as listed in Global Constraints (snake_case columns; the DB modules translate to/from the camelCase shapes above).

`src/db/index.js`: `openDb(path)` returns `new Database(path)` (from `better-sqlite3`) with `db.pragma('journal_mode = WAL')` skipped for `:memory:` paths (WAL requires a real file) — detect via `path !== ':memory:'`. `runMigrations(db)` reads and executes `migrations/001_init.sql` via `db.exec(sql)`.

`src/db/sessions.js`, `src/db/tokens.js`, `src/db/orders.js`: implement each function above using prepared statements (`db.prepare(...)`). Row-to-object mapping converts snake_case columns to the camelCase shapes given in Interfaces.

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test test/db.test.js`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add migrations/ src/db/ test/db.test.js
git commit -m "db: schema, migrations, sessions/tokens/orders access layer"
```

---

### Task 3: JWT sign/verify module

**Files:**
- Create: `src/auth/jwt.js`
- Test: `test/jwt.test.js`

**Interfaces:**
- Produces: `sign(payload: { sessionId: string, role: string }, ttlSeconds: number, secret: string): { token: string, jti: string, exp: number }` — generates its own `jti` via `nanoid`, sets `exp = now + ttlSeconds`, signs with HS256. `verify(token: string, secret: string): { sessionId: string, role: string, jti: string, exp: number }` — throws (lets `jsonwebtoken`'s own error propagate) on bad signature, tampering, or expiry.

- [ ] **Step 1: Write the failing tests**

```js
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
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test test/jwt.test.js`
Expected: FAIL (cannot find module `../src/auth/jwt.js`)

- [ ] **Step 3: Implement `sign` and `verify` in `src/auth/jwt.js`**

Use `jsonwebtoken`'s `jwt.sign(payload, secret, { expiresIn: ttlSeconds })` won't let you read back a generated `jti` easily — generate the `jti` yourself via `nanoid()` first, include it in the payload (`{ ...payload, jti }`), sign with `{ expiresIn: ttlSeconds }`, and separately compute `exp = Math.floor(Date.now() / 1000) + ttlSeconds` to return alongside `token` and `jti` (don't re-decode the token to get `exp` — you already know it). `verify` is a thin wrapper over `jwt.verify(token, secret)` that returns the decoded payload; let its exceptions propagate unmodified.

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test test/jwt.test.js`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/auth/jwt.js test/jwt.test.js
git commit -m "auth: JWT sign/verify with generated jti"
```

---

### Task 4: Admin session API

**Files:**
- Create: `src/routes/admin.js`
- Modify: `src/app.js` (register the plugin; `buildApp(opts)` now accepts `opts.db`, `opts.adminToken`, `opts.jwtSecret`, `opts.baseUrl`, `opts.linkOpenTtlMin` and passes them through)
- Test: `test/admin-routes.test.js`

**Interfaces:**
- Consumes: `createSession`, `getSession`, `activateSession`, `endSession` (Task 2), `createToken`, `revokeAllForSession` (Task 2), `sign` (Task 3).
- Produces: a Fastify plugin registered at prefix `/admin`, exposing `POST /admin/sessions`, `POST /admin/sessions/:id/link`, `POST /admin/sessions/:id/end`. Every route in this plugin requires a matching `x-admin-token` header.

- [ ] **Step 1: Write the failing tests**

```js
// test/admin-routes.test.js
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildApp } from '../src/app.js'
import { openDb, runMigrations } from '../src/db/index.js'
import { getSession } from '../src/db/sessions.js'
import { getToken } from '../src/db/tokens.js'
import { verify } from '../src/auth/jwt.js'

function freshApp() {
  const db = openDb(':memory:')
  runMigrations(db)
  const app = buildApp({
    db,
    adminToken: 'secret',
    jwtSecret: 'jwt-secret',
    baseUrl: 'http://localhost:3000',
    linkOpenTtlMin: 60,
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
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test test/admin-routes.test.js`
Expected: FAIL (`/admin/sessions` not found / 404 from Fastify's default handler, not the assertions above)

- [ ] **Step 3: Implement the admin plugin and wire it into `buildApp`**

`src/routes/admin.js` exports a default async Fastify plugin function `(fastify, opts)`. Add a `preHandler` hook that compares `request.headers['x-admin-token']` to `opts.adminToken` and, on mismatch, `return reply.code(401).send({ error: 'unauthorized' })`. Declare each route's body schema via Fastify's built-in JSON Schema validation (e.g. `{ body: { type: 'object', required: ['minutesTotal'], properties: { minutesTotal: { type: 'integer', minimum: 1 }, orderId: { type: ['string', 'null'] } } } }`) so a bad body 400s before your handler runs.

- `POST /sessions`: call `createSession(opts.db, { orderId: body.orderId ?? null, minutesTotal: body.minutesTotal })`, reply `201` with the session.
- `POST /sessions/:id/link`: `getSession(opts.db, id)`; if missing, `404`. Otherwise `activateSession(opts.db, id)`, then `sign({ sessionId: id, role: 'viewer' }, opts.linkOpenTtlMin * 60, opts.jwtSecret)`, then `createToken(opts.db, { jti, sessionId: id, role: 'viewer', exp })`, reply `201` with `{ url: `${opts.baseUrl}/viewer.html?t=${token}` }`.
- `POST /sessions/:id/end`: `getSession(opts.db, id)`; if missing, `404`. Otherwise `endSession(opts.db, id, Math.floor(Date.now() / 1000))`, `revokeAllForSession(opts.db, id)`, reply `{ ok: true }`.

In `src/app.js`, change `buildApp(opts = {})` to also `app.register(adminRoutes, { prefix: '/admin', db: opts.db, adminToken: opts.adminToken, jwtSecret: opts.jwtSecret, baseUrl: opts.baseUrl, linkOpenTtlMin: opts.linkOpenTtlMin })`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test test/admin-routes.test.js`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/routes/admin.js src/app.js test/admin-routes.test.js
git commit -m "api: admin-token-gated session create/link/end routes"
```

---

### Task 5: Public session validate endpoint (reconnect-aware)

**Files:**
- Create: `src/routes/session.js`
- Modify: `src/app.js` (register the plugin; `buildApp(opts)` passes `opts.db`, `opts.jwtSecret` through)
- Modify: `README.md` (what's done so far, what the next plan needs — per the project's own documentation convention)
- Test: `test/session-validate.test.js`

**Interfaces:**
- Consumes: `verify` (Task 3), `getToken`, `getSession`, `markConsumed` (Task 2).
- Produces: `POST /session/validate`, public (no admin token), body `{ token: string }`.

- [ ] **Step 1: Write the failing tests**

```js
// test/session-validate.test.js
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
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test test/session-validate.test.js`
Expected: FAIL (`/session/validate` not found)

- [ ] **Step 3: Implement the session plugin, wire it in, update the README**

`src/routes/session.js` exports a default async Fastify plugin `(fastify, opts)` registering `POST /validate` (mounted at prefix `/session`, so the final path is `/session/validate`):
1. `try { decoded = verify(body.token, opts.jwtSecret) } catch { return reply.code(403).send({ error: 'invalid_or_expired' }) }`
2. `const dbToken = getToken(opts.db, decoded.jti); if (!dbToken || dbToken.revoked) return reply.code(403).send({ error: 'revoked' })`
3. `const session = getSession(opts.db, decoded.sessionId); if (!session || session.status !== 'active') return reply.code(403).send({ error: 'not_active' })`
4. `markConsumed(opts.db, decoded.jti, Math.floor(Date.now() / 1000))`
5. `reply.send({ ok: true, sessionId: session.id, minutesTotal: session.minutesTotal })`

In `src/app.js`, register: `app.register(sessionRoutes, { prefix: '/session', db: opts.db, jwtSecret: opts.jwtSecret })`.

Update `README.md`: note that Phases 0–3 (environment, skeleton, DB, JWT + session API) are done and tested; the full session/token/order lifecycle is exercisable over HTTP; no video, UI polish, or payment integration exists yet; the next plan covers the performer/viewer pages and WebRTC signaling (Phases 4–8 of the design doc).

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test test/session-validate.test.js`
Expected: PASS

Then run the full suite to confirm nothing earlier broke:

Run: `node --test`
Expected: all tests PASS

- [ ] **Step 5: Commit**

```bash
git add src/routes/session.js src/app.js README.md test/session-validate.test.js
git commit -m "api: public reconnect-aware session validate endpoint"
```

---

## Self-Review Notes

- **Spec coverage:** Phases 0–3 of the design doc are each covered (Task 1 = Phase 0+1, Task 2 = Phase 2, Task 3 = half of Phase 3, Tasks 4–5 = the rest of Phase 3). Phases 4–13 are intentionally out of scope for this plan and are called out as such in Task 5's README update.
- **Reconnect regression test:** added explicitly (Task 5's last test) since it's the exact behavior the builder check flagged as a gap in the original strict-single-use wording — this plan proves the relaxed rule, not the old one.
- **Status lifecycle ambiguity:** the design doc didn't pin down when `sessions.status` becomes `'active'` versus when `started_at` is set (those are two different later-vs-now events). Resolved explicitly in Global Constraints: `activateSession` (status) happens at link-generation time in this plan; `started_at` is left untouched here and becomes a later plan's responsibility (Phase 6/8, WebRTC connect).
- **Proportion check:** this plan is longer than the 4 phases of the spec it covers because it includes literal test code (TDD requires that); with test bodies set aside, the actual decisions pinned down (file layout, exact signatures, exact status-lifecycle semantics) are proportionate to what Phases 0–3 of the spec describe.
