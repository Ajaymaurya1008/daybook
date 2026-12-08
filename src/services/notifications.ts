import { LocalNotifications, NotificationRepeat, PermissionState } from 'app-device'
import { spentBetween, totalsFor } from '../data/analytics'
import { query, subscribeToChanges, tableVersion } from '../data/db'
import { budgetProgress, getCategory, listRecurring } from '../data/entities'
import { getPref, setPref } from '../data/prefs'
import { DAY, addDays, longDate, relativeDayLabel, startOfDay, startOfWeek } from '../domain/dates'
import { formatMoney } from '../domain/money'
import { judgeExpense } from '../domain/unusual'

/**
 * Local notifications. Nothing is sent from a server: every message is built on the device and
 * scheduled with the OS.
 *
 * Daybook records spending only while it runs (manual entry, scans, SMS scans, imports), so a
 * summary computed now stays accurate until the app runs again, and every data change reschedules.
 * Future days therefore say "nothing recorded yet", which is true unless the user opens the app.
 */

const SUMMARY_DAYS = 7
const BILL_HORIZON_DAYS = 60
const MAX_BILLS = 40 // iOS keeps at most 64 pending notifications per app.

export async function notificationPermission(): Promise<PermissionState> {
  return LocalNotifications.permissionState()
}

export async function requestNotificationPermission(): Promise<boolean> {
  const granted = await LocalNotifications.requestPermission()
  if (granted) await syncScheduledNotifications()
  return granted
}

function atHour(day: number, hour: number): number {
  return startOfDay(day) + hour * 3600 * 1000
}

function expenseCount(start: number, end: number): number {
  return query<{ count: number }>("SELECT COUNT(*) AS count FROM transactions WHERE type = 'expense' AND status = 'confirmed' AND occurred_at BETWEEN ? AND ?", [start, end])[0]?.count ?? 0
}

async function scheduleDailySummaries(now: number): Promise<void> {
  await LocalNotifications.cancel('daily-')
  if (!getPref('dailyReminder')) return
  const hour = getPref('dailyReminderHour')
  for (let offset = 0; offset < SUMMARY_DAYS; offset++) {
    const day = addDays(now, offset)
    const fireAt = atHour(day, hour)
    if (fireAt <= now + 60_000) continue
    let body = 'Nothing recorded yet today. Spent anything? Add it in a few seconds.'
    if (offset === 0) {
      const spent = spentBetween(startOfDay(now), now)
      const count = expenseCount(startOfDay(now), now)
      if (count > 0) body = `${formatMoney(spent, { decimals: 'never' })} spent today across ${count === 1 ? '1 expense' : `${count} expenses`}. Anything missing?`
    }
    await LocalNotifications.schedule({ id: `daily-${offset}`, title: 'Today in Daybook', body, fireAt, repeats: NotificationRepeat.Never })
  }
}

async function scheduleWeeklySummary(now: number): Promise<void> {
  await LocalNotifications.cancel('weekly-')
  if (!getPref('weeklySummary')) return
  // Sunday evening, covering Monday to Sunday.
  const weekStart = startOfWeek(now)
  let fireAt = atHour(addDays(weekStart, 6), 19)
  if (fireAt <= now + 60_000) fireAt = atHour(addDays(weekStart, 13), 19)
  const thisWeek = totalsFor({ start: startOfWeek(fireAt), end: now })
  const lastWeek = totalsFor({ start: addDays(startOfWeek(fireAt), -7), end: startOfWeek(fireAt) - 1 })
  const change = lastWeek.expense > 0 ? Math.round(((thisWeek.expense - lastWeek.expense) / lastWeek.expense) * 100) : undefined
  const comparison = change === undefined ? '' : change === 0 ? ', the same as last week' : `, ${Math.abs(change)}% ${change > 0 ? 'more' : 'less'} than last week`
  const body =
    thisWeek.count === 0
      ? 'No transactions recorded this week. Add anything you spent to keep your budgets accurate.'
      : `You spent ${formatMoney(thisWeek.expense, { decimals: 'never' })} this week${comparison}. Income: ${formatMoney(thisWeek.income, { decimals: 'never' })}.`
  await LocalNotifications.schedule({ id: 'weekly-summary', title: 'Your week in money', body, fireAt, repeats: NotificationRepeat.Never })
}

async function scheduleBillReminders(now: number): Promise<void> {
  await LocalNotifications.cancel('bill-')
  if (!getPref('billReminders')) return
  const upcoming = listRecurring(['active'])
    .filter((item) => item.nextDue >= startOfDay(now) && item.nextDue <= now + BILL_HORIZON_DAYS * DAY)
    .sort((a, b) => a.nextDue - b.nextDue)
    .slice(0, MAX_BILLS)
  for (const item of upcoming) {
    const fireAt = atHour(addDays(item.nextDue, -item.remindDaysBefore), 9)
    if (fireAt <= now + 60_000) continue
    const when = item.remindDaysBefore === 0 ? 'today' : item.remindDaysBefore === 1 ? 'tomorrow' : `on ${longDate(item.nextDue)}`
    await LocalNotifications.schedule({
      id: `bill-${item.id}-${startOfDay(item.nextDue)}`,
      title: item.isSubscription ? `${item.name} renews ${when}` : `${item.name} is due ${when}`,
      body: `${formatMoney(item.amount, { decimals: 'never' })}${item.isSubscription ? ' subscription. Still using it? You can pause it in Daybook.' : '. Daybook marks it paid when the payment shows up, or mark it yourself.'}`,
      fireAt,
      repeats: NotificationRepeat.Never,
    })
  }
}

let syncQueue: Promise<void> = Promise.resolve()

/**
 * Rebuilds every scheduled notification from current data and preferences. Runs one at a time:
 * each pass cancels and re-adds by prefix, so two overlapping passes could remove each other's work.
 */
export function syncScheduledNotifications(now?: number): Promise<void> {
  const run = async () => {
    if ((await LocalNotifications.permissionState()) !== PermissionState.Granted) return
    const at = now ?? Date.now()
    await scheduleDailySummaries(at)
    await scheduleWeeklySummary(at)
    await scheduleBillReminders(at)
  }
  const next = syncQueue.then(run, run)
  syncQueue = next.catch(() => undefined)
  return next
}

function readSentBudgets(): Record<string, number> {
  try {
    const value: unknown = JSON.parse(getPref('budgetAlertsSent'))
    return typeof value === 'object' && value !== null ? (value as Record<string, number>) : {}
  } catch {
    return {}
  }
}

/** Warns once per budget window when spending crosses the alert threshold, and again at 100%. */
async function checkBudgets(now: number): Promise<void> {
  if (!getPref('budgetAlerts')) return
  const sent = readSentBudgets()
  let changed = false
  for (const item of budgetProgress(now)) {
    const level = item.ratio >= 1 ? 2 : item.ratio >= item.budget.alertAt ? 1 : 0
    const key = `${item.budget.id}:${item.window.start}`
    const already = sent[key] ?? 0
    if (level === 0 || level <= already) continue
    sent[key] = level
    changed = true
    const name = item.budget.name
    await LocalNotifications.schedule({
      id: `budget-${key}-${level}`,
      title: level === 2 ? `${name} budget exceeded` : `${name} budget at ${Math.round(item.ratio * 100)}%`,
      body:
        level === 2
          ? `${formatMoney(item.spent, { decimals: 'never' })} spent of ${formatMoney(item.budget.amount, { decimals: 'never' })}.`
          : `${formatMoney(item.remaining, { decimals: 'never' })} left until ${relativeDayLabel(item.window.end, now).toLowerCase()}.`,
      fireAt: now + 1000,
      repeats: NotificationRepeat.Never,
    })
  }
  if (changed) {
    // Keep only current windows so the map does not grow forever.
    const current = new Set(budgetProgress(now).map((item) => `${item.budget.id}:${item.window.start}`))
    setPref('budgetAlertsSent', JSON.stringify(Object.fromEntries(Object.entries(sent).filter(([key]) => current.has(key)))))
  }
}

/** Notifies about new expenses much larger than usual for their category. */
async function checkUnusual(now: number): Promise<void> {
  const checkedAt = getPref('unusualCheckedAt')
  if (checkedAt === 0) {
    // First run: start from now instead of alerting about history.
    setPref('unusualCheckedAt', now)
    return
  }
  const fresh = query<{ id: string; amount: number; category_id: string | null; merchant: string; created_at: number; occurred_at: number }>(
    "SELECT id, amount, category_id, merchant, created_at, occurred_at FROM transactions WHERE type = 'expense' AND status = 'confirmed' AND is_sample = 0 AND created_at > ? ORDER BY created_at LIMIT 50",
    [checkedAt],
  )
  if (fresh.length === 0) return
  setPref('unusualCheckedAt', fresh[fresh.length - 1]!.created_at)
  if (!getPref('unusualSpendAlerts')) return
  for (const row of fresh) {
    if (row.category_id === null || row.occurred_at < now - 7 * DAY) continue
    const history = query<{ amount: number }>(
      "SELECT amount FROM transactions WHERE type = 'expense' AND status = 'confirmed' AND category_id = ? AND id <> ? AND occurred_at BETWEEN ? AND ?",
      [row.category_id, row.id, now - 180 * DAY, now],
    ).map((item) => item.amount)
    const verdict = judgeExpense(row.amount, history)
    if (!verdict.unusual) continue
    const category = getCategory(row.category_id)?.name ?? 'this category'
    await LocalNotifications.schedule({
      id: `unusual-${row.id}`,
      title: `Large ${category.toLowerCase()} expense`,
      body: `${formatMoney(row.amount, { decimals: 'never' })}${row.merchant.length > 0 ? ` at ${row.merchant}` : ''} is about ${Math.round(verdict.multiple)}× your usual ${formatMoney(verdict.typical, { decimals: 'never' })}. Not you? Check the entry.`,
      fireAt: now + 1000,
      repeats: NotificationRepeat.Never,
    })
  }
}

let started = false

/** Keeps notifications in step with the data. Call once after the database opens. */
export function startNotificationService(): void {
  if (started) return
  started = true
  let timer: ReturnType<typeof setTimeout> | undefined
  let seen = { transactions: tableVersion('transactions'), budgets: tableVersion('budgets'), recurring: tableVersion('recurring') }
  const run = async () => {
    try {
      if ((await LocalNotifications.permissionState()) !== PermissionState.Granted) return
      const now = Date.now()
      await checkBudgets(now)
      await checkUnusual(now)
      await syncScheduledNotifications(now)
    } catch (error) {
      console.warn('Notification sync failed', error)
    }
  }
  subscribeToChanges(() => {
    const next = { transactions: tableVersion('transactions'), budgets: tableVersion('budgets'), recurring: tableVersion('recurring') }
    if (next.transactions === seen.transactions && next.budgets === seen.budgets && next.recurring === seen.recurring) return
    seen = next
    if (timer !== undefined) clearTimeout(timer)
    timer = setTimeout(() => void run(), 1500)
  })
  void run()
}
