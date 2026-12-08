import { db } from '../data/db'
import { advanceRecurringDates, ensureDefaultCategories } from '../data/entities'
import { getPref, setPref } from '../data/prefs'
import { hasAnyData, seedSampleData } from '../data/seed'
import { setActiveCurrency } from '../domain/money'
import { startAppLock } from '../services/appLock'
import { startNotificationService } from '../services/notifications'
import { startSmsAutoScan } from '../services/smsScan'

/** Measured during the last launch, for the Performance screen. */
export const bootTimings = { databaseMs: 0, bootstrapMs: 0, jsUptimeAtReadyMs: 0 }

export interface BootResult {
  seeded: boolean
  error?: string
}

/**
 * Opens the database (running migrations), installs built-in categories, rolls recurring due dates
 * forward and, on a fresh install, loads realistic sample data the user can clear from Settings.
 */
export async function bootstrap(): Promise<BootResult> {
  const started = performance.now()
  try {
    startAppLock()
    setActiveCurrency(getPref('currency'))
    db()
    bootTimings.databaseMs = performance.now() - started
    ensureDefaultCategories()
    advanceRecurringDates()
    let seeded = false
    if (!getPref('onboarded') && !hasAnyData()) {
      await seedSampleData()
      seeded = true
    }
    if (!getPref('onboarded')) setPref('onboarded', true)
    startNotificationService()
    startSmsAutoScan()
    bootTimings.bootstrapMs = performance.now() - started
    bootTimings.jsUptimeAtReadyMs = performance.now()
    return { seeded }
  } catch (error) {
    return { seeded: false, error: error instanceof Error ? error.message : String(error) }
  }
}
