import { Android, iOS, type HybridObject } from 'nitro-core'

export * from '#nitro/Files'

/**
 * Reads and writes files in the app's private sandbox. Paths are absolute.
 * Work that touches the disk returns a Promise and runs off the main thread.
 */
@iOS({ language: 'swift', implementation: { className: 'HybridFiles' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridFiles' } })
export declare class Files extends HybridObject {
  /** Persistent, backed-up storage for user data such as the database. */
  static readonly documentsDirectory: string
  /** Purgeable storage for exports and temporary files. */
  static readonly cacheDirectory: string
  /** Writes UTF-8 text, creating parent directories and replacing an existing file. */
  static writeText(path: string, contents: string): Promise<void>
  /** Writes binary data given as base64, creating parent directories and replacing an existing file. */
  static writeBase64(path: string, base64: string): Promise<void>
  /** Reads a UTF-8 text file. */
  static readText(path: string): Promise<string>
  /** Reads a file as base64, for binary data such as images. */
  static readBase64(path: string): Promise<string>
  /** Whether a file or directory exists at the path. */
  static exists(path: string): boolean
  /** Deletes a file or directory tree. Does nothing if the path does not exist. */
  static remove(path: string): void
  /** The size of a file in bytes, or 0 if it does not exist. */
  static fileSize(path: string): number
}
