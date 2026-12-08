import { HapticImpact, HapticNotification, Haptics } from 'app-device'
import { getPref } from '../data/prefs'

/** Haptic feedback that honours the user's preference and never throws into UI code. */
export const haptic = {
  light: () => fire(() => Haptics.impact(HapticImpact.Light)),
  medium: () => fire(() => Haptics.impact(HapticImpact.Medium)),
  soft: () => fire(() => Haptics.impact(HapticImpact.Soft)),
  rigid: () => fire(() => Haptics.impact(HapticImpact.Rigid)),
  selection: () => fire(() => Haptics.selection()),
  success: () => fire(() => Haptics.notify(HapticNotification.Success)),
  warning: () => fire(() => Haptics.notify(HapticNotification.Warning)),
  error: () => fire(() => Haptics.notify(HapticNotification.Error)),
}

export type HapticKind = keyof typeof haptic

function fire(effect: () => void): void {
  if (!getPref('haptics')) return
  try {
    effect()
  } catch (error) {
    if (__DEV__) console.warn('Haptics failed', error)
  }
}
