// test/smoke.test.js
//
// End-to-end smoke test that starts the REAL entry point (src/index.js) as a
// child process — exercising the actual startup wiring (env parsing, db
// directory creation, migrations, buildApp) rather than a test-only
// equivalent — against an isolated temp DB_PATH, then drives the full admin
// + public API over HTTP to prove:
//   - create -> link -> validate (200) -> validate again (200, reconnect)
//   - end -> validate (403)
//   - link on the now-ended session -> 409 (Finding 3, end-to-end)
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import net from 'node:net'

const projectRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer()
    srv.unref()
    srv.on('error', reject)
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address()
      srv.close(() => resolve(port))
    })
  })
}

async function waitForHealth(baseUrl, child, timeoutMs = 10000) {
  const deadline = Date.now() + timeoutMs
  let lastErr
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`server process exited early with code ${child.exitCode}`)
    }
    try {
      const res = await fetch(`${baseUrl}/health`)
      if (res.ok) return
    } catch (err) {
      lastErr = err
    }
    await new Promise((r) => setTimeout(r, 100))
  }
  throw new Error(`server did not become healthy in time: ${lastErr}`)
}

test('real entry point (src/index.js): full admin + public API lifecycle', async () => {
  const tmpDir = mkdtempSync(path.join(tmpdir(), 'hottiecambr-smoke-'))
  const dbPath = path.join(tmpDir, 'nested', 'beta.db')
  const port = await getFreePort()
  const baseUrl = `http://127.0.0.1:${port}`
  const adminToken = 'smoke-admin-token'

  const child = spawn(process.execPath, [path.join(projectRoot, 'src', 'index.js')], {
    cwd: projectRoot,
    env: {
      ...process.env,
      PORT: String(port),
      BASE_URL: baseUrl,
      ADMIN_TOKEN: adminToken,
      JWT_SECRET: 'smoke-jwt-secret',
      DB_PATH: dbPath,
      LINK_OPEN_TTL_MIN: '60',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })

  let stderr = ''
  child.stderr.on('data', (chunk) => {
    stderr += chunk.toString()
  })

  try {
    await waitForHealth(baseUrl, child)

    // No body on /link and /end — sending a 'content-type: application/json'
    // header with an empty body makes fastify's JSON parser 400, so those
    // requests only carry the auth header.
    const authHeaders = { 'x-admin-token': adminToken }
    const jsonHeaders = { ...authHeaders, 'content-type': 'application/json' }

    const createRes = await fetch(`${baseUrl}/admin/sessions`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ minutesTotal: 15 }),
    })
    assert.equal(createRes.status, 201)
    const { id } = await createRes.json()

    const linkRes = await fetch(`${baseUrl}/admin/sessions/${id}/link`, { method: 'POST', headers: authHeaders })
    assert.equal(linkRes.status, 201)
    const { url } = await linkRes.json()
    const token = new URL(url).searchParams.get('t')
    assert.ok(token)

    const validate1 = await fetch(`${baseUrl}/session/validate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token }),
    })
    assert.equal(validate1.status, 200)
    assert.equal((await validate1.json()).ok, true)

    // Same token again — proves reconnect, not single-use.
    const validate2 = await fetch(`${baseUrl}/session/validate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token }),
    })
    assert.equal(validate2.status, 200)
    assert.equal((await validate2.json()).ok, true)

    const endRes = await fetch(`${baseUrl}/admin/sessions/${id}/end`, { method: 'POST', headers: authHeaders })
    assert.equal(endRes.status, 200)

    const validate3 = await fetch(`${baseUrl}/session/validate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token }),
    })
    assert.equal(validate3.status, 403)

    // Finding 3, end-to-end: linking an already-ended session must 409, not revive it.
    const relinkRes = await fetch(`${baseUrl}/admin/sessions/${id}/link`, { method: 'POST', headers: authHeaders })
    assert.equal(relinkRes.status, 409)

    // Finding 2, end-to-end: with no x-admin-token header at all, must 401 (not pass through).
    const noAuthRes = await fetch(`${baseUrl}/admin/sessions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ minutesTotal: 15 }),
    })
    assert.equal(noAuthRes.status, 401)
  } finally {
    child.kill()
    await new Promise((resolve) => child.once('exit', resolve))
    if (stderr) {
      // surface any server-side errors in test output for debugging
      process.stderr.write(stderr)
    }
    rmSync(tmpDir, { recursive: true, force: true })
  }
})

test('src/index.js refuses to start when ADMIN_TOKEN is missing', async () => {
  const tmpDir = mkdtempSync(path.join(tmpdir(), 'hottiecambr-smoke-noauth-'))
  const dbPath = path.join(tmpDir, 'beta.db')
  const port = await getFreePort()

  const child = spawn(process.execPath, [path.join(projectRoot, 'src', 'index.js')], {
    cwd: projectRoot,
    env: {
      ...process.env,
      PORT: String(port),
      BASE_URL: `http://127.0.0.1:${port}`,
      ADMIN_TOKEN: '',
      JWT_SECRET: 'smoke-jwt-secret',
      DB_PATH: dbPath,
    },
    stdio: ['ignore', 'ignore', 'pipe'],
  })

  const [code] = await new Promise((resolve) => {
    child.once('exit', (exitCode) => resolve([exitCode]))
  })

  rmSync(tmpDir, { recursive: true, force: true })
  assert.equal(code, 1)
})
