import { detectRecurrences } from '../domain/recurrence'
import type { PaymentMethod, RecurringPayment } from '../domain/types'
import { query, transaction } from './db'
import { getAccount, listAccounts, nextDueAfter, paymentForCycle, saveRecurring, setRecurringNextDue } from './entities'
import { createTransaction, deleteTransactions } from './transactions'

const SUBSCRIPTION_CATEGORIES = new Set(['subscriptions', 'entertainment'])

/**
 * Scans the last 13 months for steady payment patterns and stores new ones as `suggested`.
 * Merchants that already have a recurring entry, in any status including dismissed, are skipped,
 * so a dismissed suggestion never comes back. Returns how many new suggestions were added.
 */
export function refreshRecurringSuggestions(now = Date.now()): number {
  const since = now - 395 * 24 * 3600 * 1000
  const payments = query<{ merchantKey: string; merchant: string; categoryId: string | null; accountId: string; amount: number; occurredAt: number }>(
    `SELECT merchant_key AS merchantKey, merchant, category_id AS categoryId, account_id AS accountId, amount, occurred_at AS occurredAt
     FROM transactions WHERE type = 'expense' AND status = 'confirmed' AND occurred_at >= ? AND merchant_key <> ''`,
    [since],
  )
  const known = new Set(query<{ key: string }>('SELECT merchant_key AS key FROM recurring_payments').map((row) => row.key))
  let added = 0
  for (const candidate of detectRecurrences(payments, now)) {
    if (known.has(candidate.merchantKey)) continue
    let due = nextDueAfter(candidate.lastSeen, candidate.cadence)
    while (due < now - 24 * 3600 * 1000) due = nextDueAfter(due, candidate.cadence)
    saveRecurring({
      name: candidate.merchant,
      merchant: candidate.merchant,
      amount: candidate.amount,
      categoryId: candidate.categoryId,
      accountId: candidate.accountId,
      cadence: candidate.cadence,
      nextDue: due,
      isSubscription: candidate.categoryId !== null && SUBSCRIPTION_CATEGORIES.has(candidate.categoryId),
      status: 'suggested',
      remindDaysBefore: 1,
    })
    added++
  }
  return added
}

/** Why a suggestion exists, in plain words, from the matching history. */
export function suggestionReason(merchantKey: string): string | undefined {
  const rows = query<{ occurred_at: number }>("SELECT occurred_at FROM transactions WHERE merchant_key = ? AND type = 'expense' AND status = 'confirmed' ORDER BY occurred_at DESC LIMIT 13", [merchantKey])
  if (rows.length < 2) return undefined
  const gaps = rows.slice(1).map((row, index) => ((rows[index]?.occurred_at ?? 0) - row.occurred_at) / (24 * 3600 * 1000))
  const average = Math.round(gaps.reduce((sum, gap) => sum + gap, 0) / gaps.length)
  return `Paid ${rows.length} times, about every ${average} days`
}

export interface MarkedPaid {
  /** The payment Daybook recorded, or null when a matching one was already in your transactions. */
  recordedId: string | null
  previousDue: number
  nextDue: number
}

const methodForAccount: Record<string, PaymentMethod> = { credit_card: 'credit_card', wallet: 'wallet', cash: 'cash', bank: 'bank_transfer' }

/**
 * Settles the current instalment and moves the item to the next due date. If no matching payment is in
 * your transactions yet, one is recorded for the usual amount from the usual account.
 */
export function markRecurringPaid(item: RecurringPayment, now = Date.now()): MarkedPaid {
  const nextDue = nextDueAfter(item.nextDue, item.cadence)
  return transaction(() => {
    let recordedId: string | null = null
    if (paymentForCycle(item) === undefined) {
      const account = getAccount(item.accountId) ?? listAccounts()[0]
      if (account === undefined) throw new Error('Add an account first.')
      recordedId = createTransaction({
        type: 'expense',
        amount: item.amount,
        categoryId: item.categoryId,
        accountId: account.id,
        toAccountId: null,
        occurredAt: now,
        merchant: item.merchant || item.name,
        note: `${item.name} payment`,
        tags: [],
        paymentMethod: methodForAccount[account.kind] ?? 'other',
        source: 'manual',
        status: 'confirmed',
        reimbursable: false,
        receiptPath: null,
        externalRef: null,
      }).id
    }
    setRecurringNextDue(item.id, nextDue)
    return { recordedId, previousDue: item.nextDue, nextDue }
  })
}

export function undoMarkRecurringPaid(itemId: string, marked: MarkedPaid): void {
  transaction(() => {
    if (marked.recordedId !== null) deleteTransactions([marked.recordedId])
    setRecurringNextDue(itemId, marked.previousDue)
  })
}
