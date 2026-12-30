import 'dotenv/config'
import fs from 'node:fs'
import path from 'node:path'
import { buildApp } from './app.js'
import { openDb, runMigrations } from './db/index.js'

const adminToken = process.env.ADMIN_TOKEN
const jwtSecret = process.env.JWT_SECRET

// Defense in depth: the admin preHandler hook also fails closed on a
// missing/blank adminToken, but refusing to start at all is the primary
// guard — a blank ADMIN_TOKEN is literally what .env.example ships.
if (!adminToken || !jwtSecret) {
  process.stderr.write(
    'Fatal: ADMIN_TOKEN and JWT_SECRET must both be set to non-blank values before starting the server.\n'
  )
  process.exit(1)
}

const port = Number(process.env.PORT || 3000)
const baseUrl = process.env.BASE_URL
const dbPath = process.env.DB_PATH || './data/beta.db'
const linkOpenTtlMin = Number(process.env.LINK_OPEN_TTL_MIN || 60)

fs.mkdirSync(path.dirname(dbPath), { recursive: true })

const db = openDb(dbPath)
runMigrations(db)

const app = buildApp({
  logger: true,
  db,
  adminToken,
  jwtSecret,
  baseUrl,
  linkOpenTtlMin,
})

app.listen({ port, host: '0.0.0.0' }).catch((err) => {
  app.log.error(err)
  process.exit(1)
})
