import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import Database from 'better-sqlite3'

const migrationsDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'migrations')

/**
 * Opens (or creates) a better-sqlite3 database at `path`. Pass ':memory:' in tests.
 */
export function openDb(dbPath) {
  const db = new Database(dbPath)
  if (dbPath !== ':memory:') {
    db.pragma('journal_mode = WAL')
  }
  return db
}

/**
 * Runs the init migration. Idempotent — safe to call every process start.
 */
export function runMigrations(db) {
  const sql = fs.readFileSync(path.join(migrationsDir, '001_init.sql'), 'utf8')
  db.exec(sql)
}
