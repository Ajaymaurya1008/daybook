import { MMKV } from 'nitro-mmkv'
import { useSyncExternalStore } from 'react'

/**
 * Small key-value preferences kept in MMKV, outside the SQLite database, so they are available
 * synchronously at startup (theme, currency) and survive a database restore.
 */
const store = new MMKV({ id: 'daybook.prefs' })

export interface Preferences {
  theme: 'system' | 'light' | 'dark'
  currency: string
  /** Haptic feedback on presses and confirmations. */
  haptics: boolean
  /** Shows amounts as •••• until the user taps them. */
  hideAmounts: boolean
  /** Whether first-launch onboarding (sample data choice) has been completed. */
  onboarded: boolean
  /** Remind the user to log expenses each evening. */
  dailyReminder: boolean
  /** Hour of the daily reminder, 0-23. */
  dailyReminderHour: number
  /** Warn when a budget passes its alert threshold. */
  budgetAlerts: boolean
  /** Remind before recurring bills are due. */
  billReminders: boolean
  /** Weekly spending summary notification. */
  weeklySummary: boolean
  /** Require device authentication when the app opens. */
  appLock: boolean
  /** Parse transaction SMS on Android. Requires the user's explicit permission. */
  smsDetection: boolean
  /** Name shown in greetings. Never leaves the device. */
  displayName: string
  /** Newest SMS time already scanned, so each scan reads only new messages. */
  smsLastScan: number
  /** Keep the scanned bill image attached to the transaction. */
  keepBillImages: boolean
  /** When the last backup file was written, or 0. */
  lastBackupAt: number
  /** Notify about unusually large expenses compared with the user's history. */
  unusualSpendAlerts: boolean
  /** JSON map of budget id to the window start already warned about, so each warning fires once. */
  budgetAlertsSent: string
  /** Creation time of the newest expense already checked for unusual size. */
  unusualCheckedAt: number
}

const defaults: Preferences = {
  theme: 'system',
  currency: 'INR',
  haptics: true,
  hideAmounts: false,
  onboarded: false,
  dailyReminder: false,
  dailyReminderHour: 21,
  budgetAlerts: true,
  billReminders: true,
  weeklySummary: false,
  appLock: false,
  smsDetection: false,
  displayName: '',
  smsLastScan: 0,
  keepBillImages: true,
  lastBackupAt: 0,
  unusualSpendAlerts: true,
  budgetAlertsSent: '{}',
  unusualCheckedAt: 0,
}

const cache = new Map<keyof Preferences, unknown>()
const listeners = new Set<() => void>()
let version = 0

export function getPref<K extends keyof Preferences>(key: K): Preferences[K] {
  if (cache.has(key)) return cache.get(key) as Preferences[K]
  const fallback = defaults[key]
  let value: unknown
  if (typeof fallback === 'boolean') value = store.getBoolean(key)
  else if (typeof fallback === 'number') value = store.getNumber(key)
  else value = store.getString(key)
  const resolved = (value ?? fallback) as Preferences[K]
  cache.set(key, resolved)
  return resolved
}

export function setPref<K extends keyof Preferences>(key: K, value: Preferences[K]): void {
  store.set(key, value as string | number | boolean)
  cache.set(key, value)
  version++
  for (const listener of [...listeners]) listener()
}

export function resetPrefs(): void {
  store.clearAll()
  cache.clear()
  version++
  for (const listener of [...listeners]) listener()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function usePref<K extends keyof Preferences>(key: K): Preferences[K] {
  return useSyncExternalStore(subscribe, () => getPref(key))
}

/** Re-renders on any preference change. */
export function usePrefsVersion(): number {
  return useSyncExternalStore(subscribe, () => version)
}
