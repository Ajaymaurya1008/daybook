import { Android, iOS, type HybridObject } from 'nitro-core'
import type { ScanResult } from './types/ScanResult'

export * from '#nitro/TextScanner'

/**
 * On-device document capture and text recognition. Nothing is uploaded.
 *
 * iOS uses VisionKit's document camera, which finds the page edges, corrects perspective and
 * enhances contrast, then Vision's accurate text recogniser. Android uses the ML Kit document
 * scanner (edge detection, crop and rotate, gallery import) and ML Kit text recognition, both of
 * which run on the device. PDF pages are rendered with PDFKit or PdfRenderer before recognition.
 */
@iOS({ language: 'swift', implementation: { className: 'HybridTextScanner' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridTextScanner' } })
export declare class TextScanner extends HybridObject {
  /** Whether the device can run the camera document scanner. False on the iOS simulator. */
  static readonly isCameraScanAvailable: boolean
  /**
   * Opens the document scanner camera. Saves the first corrected page as a JPEG at `imagePath`
   * and recognises every page. Resolves `undefined` when the user cancels.
   */
  static scanWithCamera(imagePath: string): Promise<ScanResult | undefined>
  /** Lets the user pick a photo, saves it as a JPEG at `imagePath` and recognises it. */
  static pickImage(imagePath: string): Promise<ScanResult | undefined>
  /** Recognises an image or PDF file on disk, saving the first page as a JPEG at `imagePath`. */
  static recognizeFile(path: string, imagePath: string): Promise<ScanResult>
}
