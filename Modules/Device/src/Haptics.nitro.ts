import { Android, iOS, type HybridObject } from 'nitro-core'
import type { HapticImpact } from './types/HapticImpact'
import type { HapticNotification } from './types/HapticNotification'

export * from '#nitro/Haptics'

/**
 * Plays short tactile feedback. iOS uses the UIKit feedback generators. Android uses the
 * window's haptic feedback constants, which respect the user's system touch-feedback setting.
 */
@iOS({ language: 'swift', implementation: { className: 'HybridHaptics' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridHaptics' } })
export declare class Haptics extends HybridObject {
  /** A physical tap, for example when a toggle snaps or a sheet lands. */
  static impact(style: HapticImpact): void
  /** A light tick for moving through discrete values, such as a picker or segmented control. */
  static selection(): void
  /** Feedback for a completed task, a warning, or a failure. */
  static notify(kind: HapticNotification): void
}
