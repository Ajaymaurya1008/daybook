import { Files } from 'app-device'
import type { BackupFile } from '../data/backup'
import { resolveStoredPath } from '../platform/files'

/** Bill images live under this folder; nothing outside it is ever written during a restore. */
const RECEIPTS_FOLDER = 'receipts/'

function isSafeStoredPath(path: string): boolean {
  return path.startsWith(RECEIPTS_FOLDER) && !path.includes('..') && !path.includes('\\') && /\.(jpe?g|png|heic)$/i.test(path)
}

/** Adds every bill image the backup's transactions point to. Missing files are skipped. */
export async function withAttachments(backup: BackupFile): Promise<BackupFile> {
  const attachments: Record<string, string> = {}
  for (const row of backup.data.transactions) {
    const stored = row.receipt_path
    if (typeof stored !== 'string' || stored.length === 0 || attachments[stored] !== undefined) continue
    const path = resolveStoredPath(stored)
    if (!Files.exists(path)) continue
    attachments[stored] = await Files.readBase64(path)
  }
  return Object.keys(attachments).length === 0 ? backup : { ...backup, attachments }
}

/**
 * Writes the backup's bill images back into the receipts folder. Images already on the device are
 * left as they are. Returns how many were written.
 */
export async function restoreAttachments(backup: BackupFile): Promise<number> {
  let written = 0
  for (const [stored, base64] of Object.entries(backup.attachments ?? {})) {
    if (!isSafeStoredPath(stored) || typeof base64 !== 'string') continue
    const path = resolveStoredPath(stored)
    if (Files.exists(path)) continue
    await Files.writeBase64(path, base64)
    written += 1
  }
  return written
}
