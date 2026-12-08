import type { AnyJSON } from 'nitro-core'

/**
 * The outcome of one SQL statement run through {@linkcode Database.execute}.
 * Rows are positional so large result sets avoid repeating column names per row.
 */
export interface QueryResult {
  /** Column names in the order the statement returns them. */
  columns: string[]
  /**
   * An array with one array per row. Each value is a string, number or null; blobs are
   * returned as null.
   */
  rows: AnyJSON
  /** Rows changed by an INSERT, UPDATE or DELETE. Zero for queries. */
  rowsAffected: number
  /** The rowid of the most recent successful INSERT on this connection. */
  insertId: number
}
