/** Text recognised on a document, plus the processed image saved for the user's records. */
export interface ScanResult {
  /** Recognised lines in reading order, top to bottom. */
  lines: string[]
  /** JPEG of the (first) page after cropping and perspective correction. */
  imagePath: string
  /** Number of pages that were recognised. */
  pageCount: number
}
