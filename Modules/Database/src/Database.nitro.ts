import { Android, iOS, type AnyJSON, type HybridObject } from 'nitro-core'
import type { QueryResult } from './types/QueryResult'

export * from '#nitro/Database'

/**
 * A SQLite connection backed by a bundled SQLite build that is identical on iOS and Android.
 * Statements are serialised on the connection, so synchronous and asynchronous calls can mix.
 * `params` is an array that binds positionally to `?` placeholders. It crosses the bridge as one
 * JSON document, and result rows come back the same way, so a query costs one parse in Hermes. Strings, numbers, booleans (stored as 0/1)
 * and null are accepted.
 */
@iOS({ language: 'c++', implementation: { className: 'HybridDatabase', include: '"HybridDatabase.hpp"' } })
@Android({ language: 'c++', implementation: { className: 'HybridDatabase', include: '"HybridDatabase.hpp"' } })
export declare class Database extends HybridObject {
  /** Opens or creates the database file at an absolute path and enables WAL and foreign keys. */
  static open(path: string): Database
  /** The bundled SQLite library version, such as `3.55.0`. */
  static readonly sqliteVersion: string

  /** The absolute path this connection was opened with. */
  readonly path: string
  /** Whether {@linkcode Database.close} has not been called yet. */
  readonly isOpen: boolean

  /** Runs one statement on the calling thread. Use for small, indexed queries. */
  execute(sql: string, params: AnyJSON): QueryResult
  /** Runs one statement on a background thread. */
  executeAsync(sql: string, params: AnyJSON): Promise<QueryResult>
  /**
   * Runs one statement once per parameter set inside a single transaction, reusing the
   * prepared statement. Rolls back every change if any row fails. Returns rows affected.
   */
  executeBatchAsync(sql: string, paramSets: AnyJSON): Promise<number>
  /** Runs several semicolon-separated statements without parameters, such as a migration. */
  executeScript(sql: string): void
  /** Closes the connection. Later calls throw. */
  close(): void
}
