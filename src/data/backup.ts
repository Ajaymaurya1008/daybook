import { getSchemaVersion, notifyChanged, query, run, transaction, type SqlParam } from './db'
import { ensureDefaultCategories, invalidateCategoryCache } from './entities'

/** Tables in dependency order: parents before children, so a restore can insert top to bottom. */
const tables = ['accounts', 'categories', 'transactions', 'transaction_splits', 'budgets', 'goals', 'goal_contributions', 'recurring_payments', 'category_rules'] as const
type TableName = (typeof tables)[number]

export interface BackupFile {
  app: 'daybook'
  format: 1
  schemaVersion: number
  createdAt: number
  counts: Record<TableName, number>
  data: Record<TableName, Record<string, SqlParam>[]>
  /** Optional bill images, keyed by their stored path (relative to the documents folder), as base64. */
  attachments?: Record<string, string>
}

/** Snapshots every user table into a JSON-serialisable object. */
export function createBackup(now = Date.now()): BackupFile {
  const data = {} as BackupFile['data']
  const counts = {} as BackupFile['counts']
  for (const table of tables) {
    const rows = query<Record<string, SqlParam>>(`SELECT * FROM ${table}`)
    data[table] = rows
    counts[table] = rows.length
  }
  return { app: 'daybook', format: 1, schemaVersion: getSchemaVersion(), createdAt: now, counts, data }
}

/** Checks a parsed file before anything is deleted. Returns a reason when it cannot be restored. */
export function validateBackup(value: unknown): { ok: true; backup: BackupFile } | { ok: false; reason: string } {
  if (typeof value !== 'object' || value === null) return { ok: false, reason: 'This file is not a Daybook backup.' }
  const backup = value as Partial<BackupFile>
  if (backup.app !== 'daybook' || backup.format !== 1 || typeof backup.data !== 'object' || backup.data === null) return { ok: false, reason: 'This file is not a Daybook backup.' }
  if ((backup.schemaVersion ?? 0) > getSchemaVersion()) return { ok: false, reason: 'This backup was made by a newer version of Daybook. Update the app first.' }
  for (const table of tables) {
    if (!Array.isArray(backup.data[table])) return { ok: false, reason: `The backup is missing ${table}.` }
  }
  return { ok: true, backup: backup as BackupFile }
}

/**
 * Replaces all data with the backup inside one transaction. If any row fails to insert, the
 * transaction rolls back and the current data is left untouched.
 */
export function restoreBackup(backup: BackupFile): number {
  let restored = 0
  transaction(() => {
    for (const table of [...tables].reverse()) run(`DELETE FROM ${table}`)
    for (const table of tables) {
      const columns = new Set(query<{ name: string }>(`PRAGMA table_info(${table})`).map((column) => column.name))
      for (const row of backup.data[table]) {
        // Only copy columns this schema knows, so older backups restore into newer schemas.
        const keys = Object.keys(row).filter((key) => columns.has(key))
        if (keys.length === 0) continue
        run(`INSERT INTO ${table} (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`, keys.map((key) => row[key] ?? null))
        if (table === 'transactions') restored++
      }
    }
    // Rebuild the search index from the restored rows.
    run("INSERT INTO transactions_fts (transactions_fts) VALUES ('rebuild')")
  })
  invalidateCategoryCache()
  ensureDefaultCategories()
  notifyChanged('transactions', 'accounts', 'categories', 'budgets', 'goals', 'recurring', 'rules')
  return restored
}

/** Deletes everything the user has recorded and reinstalls the built-in categories. */
export function eraseAllData(): void {
  transaction(() => {
    for (const table of [...tables].reverse()) run(`DELETE FROM ${table}`)
    run("INSERT INTO transactions_fts (transactions_fts) VALUES ('rebuild')")
  })
  invalidateCategoryCache()
  ensureDefaultCategories()
  notifyChanged('transactions', 'accounts', 'categories', 'budgets', 'goals', 'recurring', 'rules')
}
