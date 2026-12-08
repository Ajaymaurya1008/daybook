import { Android, iOS, type HybridObject } from 'nitro-core'
import type { PermissionState } from './types/PermissionState'

export * from '#nitro/SpeechRecognizer'

/**
 * Speech-to-text for voice entry. Audio is streamed to the platform recogniser and never written
 * to disk. Recognition runs on the device when the platform supports it for the locale
 * (`supportsOnDeviceRecognition` on iOS, `EXTRA_PREFER_OFFLINE` on Android); otherwise the
 * platform's own speech service may process it.
 */
@iOS({ language: 'swift', implementation: { className: 'HybridSpeechRecognizer' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridSpeechRecognizer' } })
export declare class SpeechRecognizer extends HybridObject {
  /** Whether a recogniser exists for the locale on this device. */
  static isAvailable(locale: string): boolean
  /** Whether recognition for the locale can run fully on the device. */
  static isOnDevice(locale: string): boolean
  /** Combined microphone and speech-recognition permission. */
  static permissionState(): Promise<PermissionState>
  /** Shows the system prompts when needed. Resolves `true` when both are granted. */
  static requestPermission(): Promise<boolean>
  /**
   * Starts listening. `onPartial` receives the running transcript. Resolves with the final
   * transcript when the speaker pauses or {@linkcode stop} is called, or rejects on an error.
   */
  static listen(locale: string, onPartial: (text: string) => void): Promise<string>
  /** Stops listening and finalises the current transcript. */
  static stop(): void
}
