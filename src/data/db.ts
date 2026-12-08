import { Database } from 'app-database'
import { Files } from 'app-device'
import { useSyncExternalStore } from 'react'
import { migrations } from './schema'

export type SqlParam = string | number | boolean | null

let connection: Database | undefined
let schemaVersion = 0

export const databaseFileName = 'daybook.sqlite'

export function databasePath(): string {
  return `${Files.documentsDirectory}/${databaseFileName}`
}

/** Returns the shared connection, opening it and applying migrations on first use. */
export function db(): Database {
  if (connection === undefined) {
    const opened = Database.open(databasePath())
    // The schema's ON DELETE clauses (splits, contributions, rules) only run with this on.
    opened.executeScript('PRAGMA foreign_keys = ON;')
    migrate(opened)
    connection = opened
  }
  return connection
}

function migrate(database: Database): void {
  const current = Number((database.execute('PRAGMA user_version', null).rows as number[][])[0]?.[0] ?? 0)
  for (let version = current; version < migrations.length; version++) {
    try {
      database.executeScript(`BEGIN; ${migrations[version]} PRAGMA user_version = ${version + 1}; COMMIT;`)
    } catch (error) {
      // sqlite3_exec stops at the failing statement and leaves the transaction open.
      try {
        database.executeScript('ROLLBACK;')
      } catch {
        // No transaction was open.
      }
      throw new Error(`Database migration ${version + 1} failed: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
  schemaVersion = migrations.length
}

export function getSchemaVersion(): number {
  return schemaVersion
}

/** Runs a query synchronously and maps each row to an object keyed by column name. */
export function query<T>(sql: string, params: SqlParam[] = []): T[] {
  const result = db().execute(sql, params)
  return mapRows<T>(result.columns, result.rows as unknown[][])
}

/** Runs a query on a background thread. Use for large result sets such as full transaction lists. */
export async function queryAsync<T>(sql: string, params: SqlParam[] = []): Promise<T[]> {
  const result = await db().executeAsync(sql, params)
  return mapRows<T>(result.columns, result.rows as unknown[][])
}

/** Returns the first column of the first row, or undefined. */
export function scalar<T = number>(sql: string, params: SqlParam[] = []): T | undefined {
  const result = db().execute(sql, params)
  const rows = result.rows as unknown[][]
  return rows[0]?.[0] as T | undefined
}

export function run(sql: string, params: SqlParam[] = []): { changes: number; insertId: number } {
  const result = db().execute(sql, params)
  return { changes: result.rowsAffected, insertId: result.insertId }
}

/** Runs `work` inside a transaction. Any exception rolls back every statement it ran. */
export function transaction<T>(work: () => T): T {
  const database = db()
  database.execute('BEGIN IMMEDIATE', null)
  try {
    const value = work()
    database.execute('COMMIT', null)
    return value
  } catch (error) {
    database.execute('ROLLBACK', null)
    throw error
  }
}

function mapRows<T>(columns: string[], rows: unknown[][]): T[] {
  const count = columns.length
  const objects: T[] = new Array(rows.length)
  for (let index = 0; index < rows.length; index++) {
    const row = rows[index]!
    const object: Record<string, unknown> = {}
    for (let column = 0; column < count; column++) object[columns[column]!] = row[column]
    objects[index] = object as T
  }
  return objects
}

/** Closes the connection so the file can be replaced (restore) or deleted (erase all data). */
export function closeDatabase(): void {
  connection?.close()
  connection = undefined
}

// Change notification -------------------------------------------------------------------------

/** Tables that screens can depend on. Writers announce which ones they touched. */
export type Table = 'transactions' | 'accounts' | 'categories' | 'budgets' | 'goals' | 'recurring' | 'rules' | 'bank_links'

const versions: Record<Table, number> = {
  transactions: 0,
  accounts: 0,
  categories: 0,
  budgets: 0,
  goals: 0,
  recurring: 0,
  rules: 0,
  bank_links: 0,
}
const listeners = new Set<() => void>()
let globalVersion = 0
let pendingNotify = false

/** Marks tables as changed. Notifications are coalesced into one per JavaScript task. */
export function notifyChanged(...tables: Table[]): void {
  for (const table of tables) versions[table]++
  globalVersion++
  if (pendingNotify) return
  pendingNotify = true
  queueMicrotask(() => {
    pendingNotify = false
    for (const listener of [...listeners]) listener()
  })
}

/** For services outside React: called once per batch of changes. Returns an unsubscribe function. */
export function subscribeToChanges(listener: () => void): () => void {
  return subscribe(listener)
}

/** The current change counter of a table, to tell which tables a batch touched. */
export function tableVersion(table: Table): number {
  return versions[table]
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/**
 * Returns a number that changes whenever any of `tables` changes. Use it as a memo dependency so
 * a screen re-queries only when its data actually changed.
 */
export function useTablesVersion(tables: Table[]): string {
  return useSyncExternalStore(subscribe, () => tables.map((table) => versions[table]).join('.'))
}

export function useDataVersion(): number {
  return useSyncExternalStore(subscribe, () => globalVersion)
}
