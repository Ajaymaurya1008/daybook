import { Android, iOS, type HybridObject } from 'nitro-core'

export * from '#nitro/AppLifecycle'

/**
 * Reports when the app moves to the background and back, for the app lock. iOS uses
 * didEnterBackground and willEnterForeground, so system sheets such as Face ID (which only make the
 * app inactive) don't count. Android counts started activities.
 */
@iOS({ language: 'swift', implementation: { className: 'HybridAppLifecycle' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridAppLifecycle' } })
export declare class AppLifecycle extends HybridObject {
  /** Whether the app is currently in the foreground. */
  static isForeground(): boolean
  /** Replaces the listener. Called with `false` on entering the background and `true` on return. */
  static setListener(onChange: (foreground: boolean) => void): void
}
