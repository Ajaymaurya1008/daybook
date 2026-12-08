import { Android, iOS, type HybridObject } from 'nitro-core'
import type { BiometryKind } from './types/BiometryKind'

export * from '#nitro/Biometrics'

/**
 * Device owner authentication for the app lock. iOS uses LocalAuthentication; Android uses
 * androidx.biometric's BiometricPrompt. Both fall back to the device passcode, PIN or pattern.
 */
@iOS({ language: 'swift', implementation: { className: 'HybridBiometrics' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridBiometrics' } })
export declare class Biometrics extends HybridObject {
  /** The biometric the device has enrolled, or `None`. */
  static biometryKind(): BiometryKind
  /** Whether any owner authentication (biometric or passcode) is set up. */
  static isDeviceSecure(): boolean
  /**
   * Asks the owner to authenticate. Resolves `true` on success and `false` when the user cancels
   * or fails; rejects when authentication is unavailable.
   */
  static authenticate(reason: string): Promise<boolean>
}
