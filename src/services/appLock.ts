import { Biometrics, BiometryKind } from 'app-device'
import { Platform } from 'nitro-ui-core'
import { getPref, setPref } from '../data/prefs'
import { createStore, useStore } from '../state/store'
import { onAppForegroundChange } from './lifecycle'

/**
 * App lock. When on, Daybook asks for the device owner (Face ID, Touch ID, fingerprint or the
 * device passcode) when it opens and when it returns after `GRACE_MS` in the background. The lock
 * relies entirely on the device's own authentication; Daybook stores no PIN of its own.
 */
export const GRACE_MS = 30_000

const lockedStore = createStore(false)
let backgroundedAt: number | undefined
let started = false

export function useAppLocked(): boolean {
  return useStore(lockedStore)
}

export function biometryLabel(): string {
  const kind = Biometrics.biometryKind()
  if (kind === BiometryKind.FaceID) return 'Face ID'
  if (kind === BiometryKind.TouchID) return 'Touch ID'
  if (kind === BiometryKind.OpticID) return 'Optic ID'
  if (kind === BiometryKind.Biometric) return 'fingerprint or face'
  return Platform.OS === 'ios' ? 'passcode' : 'screen lock'
}

/** Call once at startup, before the first frame of data is shown. */
export function startAppLock(): void {
  if (started) return
  started = true
  if (getPref('appLock')) lockedStore.set(true)
  onAppForegroundChange((foreground) => {
    if (!getPref('appLock')) return
    if (!foreground) {
      backgroundedAt = Date.now()
      return
    }
    if (backgroundedAt !== undefined && Date.now() - backgroundedAt >= GRACE_MS) lockedStore.set(true)
    backgroundedAt = undefined
  })
}

export type UnlockOutcome = { kind: 'unlocked' } | { kind: 'cancelled' } | { kind: 'unavailable' } | { kind: 'failed'; message: string }

let pendingUnlock: Promise<UnlockOutcome> | undefined

/**
 * Asks the owner to unlock. A second call while a prompt is open joins it: starting another
 * evaluation would cancel the visible prompt ("Canceled by another authentication") under the user.
 */
export function unlock(): Promise<UnlockOutcome> {
  pendingUnlock ??= authenticateToUnlock().finally(() => {
    pendingUnlock = undefined
  })
  return pendingUnlock
}

async function authenticateToUnlock(): Promise<UnlockOutcome> {
  if (!Biometrics.isDeviceSecure()) {
    // With no passcode there is nothing to check against, so the lock cannot protect anything.
    setPref('appLock', false)
    lockedStore.set(false)
    return { kind: 'unavailable' }
  }
  try {
    const ok = await Biometrics.authenticate('Unlock Daybook')
    if (ok) lockedStore.set(false)
    return { kind: ok ? 'unlocked' : 'cancelled' }
  } catch (error) {
    return { kind: 'failed', message: error instanceof Error ? error.message : String(error) }
  }
}

/** Turns the lock on only after the owner proves they can unlock it. */
export async function enableAppLock(): Promise<{ ok: boolean; message?: string }> {
  if (!Biometrics.isDeviceSecure()) {
    return { ok: false, message: Platform.OS === 'ios' ? 'Set a passcode in the Settings app first. App lock uses your iPhone’s Face ID, Touch ID or passcode.' : 'Set a screen lock in system settings first. App lock uses your phone’s fingerprint, face or screen lock.' }
  }
  try {
    const ok = await Biometrics.authenticate('Turn on app lock')
    if (!ok) return { ok: false }
    setPref('appLock', true)
    return { ok: true }
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) }
  }
}

export function disableAppLock(): void {
  setPref('appLock', false)
  lockedStore.set(false)
}
