import { PermissionState, SmsInbox } from 'app-device'
import { getPref, setPref } from '../data/prefs'
import { importSmsMessages, type SmsScanSummary } from '../data/smsImport'
import { onAppForegroundChange } from './lifecycle'

const DAY = 24 * 3600 * 1000
/** How far back the very first scan looks. */
export const FIRST_SCAN_WINDOW = 30 * DAY
/** Automatic scans are skipped if one ran this recently. */
const AUTO_INTERVAL_MS = 60_000

let running: Promise<SmsScanSummary> | undefined
let lastAutoScan = 0
let started = false

/** Reads bank alerts received since the last scan and saves them as pending entries. */
export function scanSmsInbox(): Promise<SmsScanSummary> {
  running ??= (async () => {
    const last = getPref('smsLastScan')
    const since = last > 0 ? last + 1 : Date.now() - FIRST_SCAN_WINDOW
    const messages = await SmsInbox.read(since, 2000)
    const result = await importSmsMessages(messages)
    if (result.newest > 0) setPref('smsLastScan', result.newest)
    return result
  })().finally(() => {
    running = undefined
  })
  return running
}

/** Runs a scan in the background when detection is on and the permission is still granted. */
async function autoScan(): Promise<void> {
  if (!SmsInbox.isSupported || !getPref('smsDetection')) return
  if (Date.now() - lastAutoScan < AUTO_INTERVAL_MS) return
  lastAutoScan = Date.now()
  try {
    // The user can revoke the permission in system settings at any time; never prompt from here.
    if ((await SmsInbox.permissionState()) !== PermissionState.Granted) return
    await scanSmsInbox()
  } catch {
    // A failed background scan is retried on the next launch or return; the SMS screen shows errors.
  }
}

/**
 * Android only: checks for new bank alerts when Daybook opens and each time it comes back to the
 * foreground. New payments appear as pending entries on Home for the user to confirm.
 */
export function startSmsAutoScan(): void {
  if (started || !SmsInbox.isSupported) return
  started = true
  void autoScan()
  onAppForegroundChange((foreground) => {
    if (foreground) void autoScan()
  })
}
