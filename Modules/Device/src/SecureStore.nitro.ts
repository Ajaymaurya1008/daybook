import { Android, iOS, type HybridObject } from 'nitro-core'

export * from '#nitro/SecureStore'

/**
 * Small secrets such as consent tokens, encrypted at rest. iOS stores them in the Keychain,
 * readable only on this device after first unlock. Android encrypts them with an AES-GCM key held
 * in the Android Keystore and keeps the ciphertext in private preferences. Not included in backups.
 */
@iOS({ language: 'swift', implementation: { className: 'HybridSecureStore' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridSecureStore' } })
export declare class SecureStore extends HybridObject {
  static set(key: string, value: string): Promise<void>
  /** Resolves `undefined` when nothing is stored under the key. */
  static get(key: string): Promise<string | undefined>
  static remove(key: string): Promise<void>
}
