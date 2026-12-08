import { Files, Share } from 'app-device'
import { toBase64 } from '../lib/base64'

/** Where exports are written before sharing. Purgeable, and the only cache folder shared with other apps. */
export function exportsDirectory(): string {
  return `${Files.cacheDirectory}/exports`
}

/** Persistent folder for on-device backups and attachments. */
export function documentsPath(...parts: string[]): string {
  return [Files.documentsDirectory, ...parts].join('/')
}

/**
 * Paths saved in the database are relative to the documents folder, because iOS moves the app's
 * container when the app updates. These convert between the stored and the usable form.
 */
export function toStoredPath(absolute: string): string {
  const root = `${Files.documentsDirectory}/`
  return absolute.startsWith(root) ? absolute.slice(root.length) : absolute
}

export function resolveStoredPath(stored: string): string {
  return stored.startsWith('/') ? stored : documentsPath(stored)
}

export async function writeFile(path: string, contents: string | Uint8Array): Promise<void> {
  if (typeof contents === 'string') await Files.writeText(path, contents)
  else await Files.writeBase64(path, toBase64(contents))
}

export const readTextFile = (path: string) => Files.readText(path)
export const fileExists = (path: string) => Files.exists(path)
export const fileSize = (path: string) => Files.fileSize(path)
export const removeFile = (path: string) => Files.remove(path)

/** Opens the system share sheet. Resolves true when the user completed an action (always true on Android). */
export function shareFile(path: string, mimeType: string, title: string): Promise<boolean> {
  return Share.shareFile(path, mimeType, title)
}

/** Lets the user choose a file; returns a private copy's path, or undefined if they cancel. */
export function pickDocument(mimeTypes: string[]): Promise<string | undefined> {
  return Share.pickDocument(mimeTypes)
}

export function fileName(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1)
}
