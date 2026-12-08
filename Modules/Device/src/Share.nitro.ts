import { Android, iOS, type HybridObject } from 'nitro-core'

export * from '#nitro/Share'

/**
 * Moves files across the app sandbox boundary with the system UI. iOS presents
 * UIActivityViewController and UIDocumentPickerViewController. Android sends ACTION_SEND through
 * a FileProvider and opens ACTION_OPEN_DOCUMENT through the Storage Access Framework.
 */
@iOS({ language: 'swift', implementation: { className: 'HybridShare' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridShare' } })
export declare class Share extends HybridObject {
  /**
   * Presents the share sheet for a file in the app's cache or documents directory, so the user
   * can save it to Files, Drive, email or another app. Resolves `true` when the user completed an
   * action. Android cannot report completion, so it resolves `true` once the chooser opens.
   */
  static shareFile(path: string, mimeType: string, title: string): Promise<boolean>
  /**
   * Lets the user choose a document matching one of the MIME types and copies it into the cache
   * directory. Resolves with the copy's path, or `undefined` when the user cancels.
   */
  static pickDocument(mimeTypes: string[]): Promise<string | undefined>
}
