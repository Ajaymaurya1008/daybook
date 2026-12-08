import { TextScanner } from 'app-device'
import { getTransaction, updateTransaction } from '../data/transactions'
import { documentsPath, removeFile, resolveStoredPath, toStoredPath } from '../platform/files'

export type ReceiptSource = 'camera' | 'photo'

export const canScanWithCamera = (): boolean => TextScanner.isCameraScanAvailable

/**
 * Lets the user photograph or pick a bill and attaches it to a transaction, replacing any earlier
 * image. The image stays in Daybook's private folder on this device. Resolves false if they cancel.
 */
export async function attachReceipt(transactionId: string, source: ReceiptSource): Promise<boolean> {
  const imagePath = documentsPath('receipts', `bill-${Date.now()}.jpg`)
  const scan = source === 'camera' ? await TextScanner.scanWithCamera(imagePath) : await TextScanner.pickImage(imagePath)
  if (scan === undefined) return false
  const transaction = getTransaction(transactionId)
  if (transaction === undefined) {
    removeFile(scan.imagePath)
    throw new Error('This transaction no longer exists.')
  }
  const previous = transaction.receiptPath
  updateTransaction(transactionId, { ...transaction, receiptPath: toStoredPath(scan.imagePath) })
  if (previous !== null) removeFile(resolveStoredPath(previous))
  return true
}

/** Detaches the bill image and deletes the file from this device. */
export function removeReceipt(transactionId: string): void {
  const transaction = getTransaction(transactionId)
  if (transaction === undefined || transaction.receiptPath === null) return
  const path = transaction.receiptPath
  updateTransaction(transactionId, { ...transaction, receiptPath: null })
  removeFile(resolveStoredPath(path))
}
