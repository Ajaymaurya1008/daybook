import { clearConversation } from '../assistant/conversation'
import { exportsDirectory, documentsPath, removeFile } from '../platform/files'
import { eraseAllData } from './backup'
import { forgetConsents } from './bank'
import { clearSampleData } from './seed'

/** Clears sample records, including demo bank connections and their stored consent keys. */
export async function clearSampleEverywhere(): Promise<void> {
  await forgetConsents('demo')
  clearSampleData()
  clearConversation()
}

/**
 * Erases everything Daybook stores about the user's money: database rows, bank consent keys,
 * attached bill images and exported files waiting to be shared. Backups the user saved and
 * preferences are kept.
 */
export async function eraseEverything(): Promise<void> {
  await forgetConsents('all')
  eraseAllData()
  removeFile(documentsPath('receipts'))
  removeFile(exportsDirectory())
  clearConversation()
}
