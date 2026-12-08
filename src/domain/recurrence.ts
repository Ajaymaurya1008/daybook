import type { Paise } from './money'
import type { Cadence } from './types'

export interface RecurrenceCandidate {
  merchantKey: string
  merchant: string
  categoryId: string | null
  accountId: string
  cadence: Cadence
  amount: Paise
  occurrences: number
  lastSeen: number
  /** Median gap between payments in days, shown to the user as the reason for the suggestion. */
  intervalDays: number
}

interface Payment {
  merchantKey: string
  merchant: string
  categoryId: string | null
  accountId: string
  amount: Paise
  occurredAt: number
}

const DAY = 24 * 3600 * 1000
const windows: { cadence: Cadence; min: number; max: number; minCount: number }[] = [
  { cadence: 'weekly', min: 6, max: 8, minCount: 4 },
  { cadence: 'monthly', min: 26, max: 35, minCount: 3 },
  { cadence: 'quarterly', min: 84, max: 98, minCount: 3 },
  { cadence: 'yearly', min: 350, max: 380, minCount: 2 },
]

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 0 ? ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2 : (sorted[middle] ?? 0)
}

/**
 * Finds merchants paid on a steady rhythm with steady amounts. A pattern needs most gaps to sit in
 * one cadence window and amounts within 15% of their median, so ordinary repeat shopping (groceries,
 * food delivery) does not qualify. Results are only suggestions: the user confirms each one.
 */
export function detectRecurrences(payments: Payment[], now = Date.now()): RecurrenceCandidate[] {
  const groups = new Map<string, Payment[]>()
  for (const payment of payments) {
    if (payment.merchantKey.length === 0) continue
    const list = groups.get(payment.merchantKey) ?? []
    list.push(payment)
    groups.set(payment.merchantKey, list)
  }
  const candidates: RecurrenceCandidate[] = []
  for (const [key, list] of groups) {
    if (list.length < 2) continue
    list.sort((a, b) => a.occurredAt - b.occurredAt)
    const gaps = list.slice(1).map((payment, index) => (payment.occurredAt - (list[index]?.occurredAt ?? payment.occurredAt)) / DAY)
    const gap = median(gaps)
    const window = windows.find((item) => gap >= item.min && gap <= item.max)
    if (window === undefined || list.length < window.minCount) continue
    const inWindow = gaps.filter((value) => value >= window.min * 0.8 && value <= window.max * 1.2).length
    if (inWindow / gaps.length < 0.75) continue
    const amounts = list.map((payment) => payment.amount)
    const typical = median(amounts)
    if (amounts.some((amount) => Math.abs(amount - typical) > typical * 0.15)) continue
    const last = list[list.length - 1]!
    // A pattern that stopped more than two cycles ago is history, not a commitment.
    if (now - last.occurredAt > gap * 2.2 * DAY) continue
    candidates.push({ merchantKey: key, merchant: last.merchant, categoryId: last.categoryId, accountId: last.accountId, cadence: window.cadence, amount: Math.round(typical), occurrences: list.length, lastSeen: last.occurredAt, intervalDays: Math.round(gap) })
  }
  return candidates.sort((a, b) => b.amount - a.amount)
}
