import { pairOwnTransfers, type Movement } from '../domain/transfers'
import type { Transaction } from '../domain/types'
import { query, transaction } from './db'
import { getTransaction, updateTransaction, type TransactionDraft } from './transactions'

const WINDOW_MS = 3 * 24 * 3600 * 1000
const NOTE = 'Between your accounts'

function movementOf(draft: Pick<TransactionDraft, 'type' | 'accountId' | 'amount' | 'occurredAt'>): Movement | undefined {
  if (draft.type === 'transfer') return undefined
  return { accountId: draft.accountId, direction: draft.type === 'expense' ? 'debit' : 'credit', amount: draft.amount, at: draft.occurredAt }
}

function asTransfer(debit: TransactionDraft, credit: Pick<TransactionDraft, 'accountId' | 'externalRef' | 'status'>): TransactionDraft {
  const refs = [debit.externalRef, credit.externalRef].filter((ref): ref is string => ref !== null && ref.length > 0)
  return {
    ...debit,
    type: 'transfer',
    categoryId: null,
    toAccountId: credit.accountId,
    merchant: '',
    note: debit.note.length > 0 ? `${NOTE} · ${debit.note}` : NOTE,
    status: debit.status === 'pending' || credit.status === 'pending' ? 'pending' : 'confirmed',
    externalRef: refs.length > 0 ? [...new Set(refs)].join(' ') : null,
  }
}

/**
 * Money that leaves one of your accounts and lands in another (a card bill paid from savings, a
 * wallet top-up) is a transfer, not spending plus income. This merges such pairs in a new batch, and
 * pairs a new movement with a matching entry still waiting for review from an earlier scan.
 * Entries you already confirmed are never changed.
 */
export function mergeOwnTransfers(drafts: TransactionDraft[]): { drafts: TransactionDraft[]; merged: number } {
  const indexed = drafts.map((draft, index) => ({ draft, index, movement: movementOf(draft) })).filter((item): item is typeof item & { movement: Movement } => item.movement !== undefined)
  const pairs = pairOwnTransfers(indexed.map((item) => item.movement), WINDOW_MS).map(([debit, credit]) => [indexed[debit]!.index, indexed[credit]!.index] as const)
  const used = new Set(pairs.flat())
  const result: TransactionDraft[] = pairs.map(([debit, credit]) => asTransfer(drafts[debit]!, drafts[credit]!))
  let merged = pairs.length

  const conversions: { id: string; draft: TransactionDraft }[] = []
  const claimed = new Set<string>()
  drafts.forEach((draft, index) => {
    if (used.has(index)) return
    const movement = movementOf(draft)
    const match = movement === undefined ? undefined : pendingCounterpart(movement, claimed)
    if (match === undefined) {
      result.push(draft)
      return
    }
    claimed.add(match.id)
    const debit = movement!.direction === 'debit' ? draft : match
    const credit = movement!.direction === 'debit' ? match : draft
    conversions.push({ id: match.id, draft: asTransfer({ ...debit, id: match.id }, credit) })
    merged += 1
  })
  if (conversions.length > 0) {
    transaction(() => {
      for (const conversion of conversions) updateTransaction(conversion.id, conversion.draft)
    })
  }
  return { drafts: result, merged }
}

/** An unconfirmed, unsplit entry in another account moving the same amount the other way. */
function pendingCounterpart(movement: Movement, claimed: Set<string>): Transaction | undefined {
  const rows = query<{ id: string }>(
    `SELECT id FROM transactions
     WHERE status = 'pending' AND type = ? AND account_id <> ? AND amount = ? AND occurred_at BETWEEN ? AND ?
       AND id NOT IN (SELECT transaction_id FROM transaction_splits)
     ORDER BY ABS(occurred_at - ?) LIMIT 5`,
    [movement.direction === 'debit' ? 'income' : 'expense', movement.accountId, movement.amount, movement.at - WINDOW_MS, movement.at + WINDOW_MS, movement.at],
  )
  const row = rows.find((item) => !claimed.has(item.id))
  return row === undefined ? undefined : getTransaction(row.id)
}
