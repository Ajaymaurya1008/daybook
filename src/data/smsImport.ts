import { accountForSms, isLikelyFinancialSender, parseBankSms, type ParsedSms } from '../domain/sms'
import type { Account, TransactionType } from '../domain/types'
import { query } from './db'
import { listAccounts } from './entities'
import { mergeOwnTransfers } from './ownTransfers'
import { deleteTransactions, findLikelyDuplicate, insertTransactionsBatch, suggestCategoryFor, type TransactionDraft } from './transactions'

export interface SmsInput {
  sender: string
  body: string
  receivedAt: number
}

export interface SmsScanSummary {
  /** Messages handed to the parser. */
  read: number
  /** Messages skipped because the sender does not look like a bank, card or wallet. */
  personal: number
  /** New pending transactions saved for review. */
  added: number
  duplicates: number
  /** Financial-looking messages that were not transactions: OTPs, offers, reminders. */
  ignored: number
  /** Declined or failed payments, which moved no money. */
  failed: number
  /** Newest receive time seen, so the next scan can start after it. */
  newest: number
  /** Debit and credit alerts recognised as money moving between your own accounts. */
  transfers: number
}

/** Turns a parsed SMS into a pending draft, or undefined when it should not be recorded. */
export function draftFromSms(sms: ParsedSms, accounts: Account[]): TransactionDraft | undefined {
  if (sms.status === 'failed') return undefined
  const account = accountForSms(sms, accounts)
  if (account === undefined) return undefined
  const cash = accounts.find((item) => item.kind === 'cash' && item.id !== account.id)
  const type: TransactionType = sms.atmWithdrawal && cash !== undefined ? 'transfer' : sms.direction === 'credit' ? 'income' : 'expense'
  const merchant = sms.merchant.length > 0 ? sms.merchant : sms.bank
  const note = sms.status === 'refund' ? 'Refund' : sms.atmWithdrawal ? 'ATM withdrawal' : ''
  return {
    type,
    amount: sms.amount,
    categoryId: type === 'transfer' ? null : (suggestCategoryFor({ merchant, note, type, source: 'sms' })?.categoryId ?? null),
    accountId: account.id,
    toAccountId: type === 'transfer' ? cash!.id : null,
    occurredAt: sms.occurredAt,
    merchant,
    note,
    tags: [],
    paymentMethod: sms.atmWithdrawal ? 'cash' : sms.paymentMethod,
    source: 'sms',
    status: 'pending',
    reimbursable: false,
    receiptPath: null,
    externalRef: sms.reference.length > 0 ? sms.reference : null,
  }
}

/**
 * Parses messages on the device and saves real transactions as pending entries for the user to
 * confirm. Message text is never stored: only the parsed amount, merchant, date and reference.
 * @param filterSenders Skip senders that look like people. Off for text the user pasted on purpose.
 */
export async function importSmsMessages(messages: SmsInput[], filterSenders = true): Promise<SmsScanSummary> {
  const accounts = listAccounts()
  if (accounts.length === 0) throw new Error('Add an account first, so detected payments have somewhere to go.')
  const summary: SmsScanSummary = { read: messages.length, personal: 0, added: 0, duplicates: 0, ignored: 0, failed: 0, newest: 0, transfers: 0 }
  const drafts: TransactionDraft[] = []
  const seenRefs = new Set<string>()
  for (const message of messages) {
    summary.newest = Math.max(summary.newest, message.receivedAt)
    if (filterSenders && !isLikelyFinancialSender(message.sender)) {
      summary.personal += 1
      continue
    }
    const parsed = parseBankSms(message.sender, message.body, message.receivedAt)
    if (!parsed.ok) {
      summary.ignored += 1
      continue
    }
    if (parsed.value.status === 'failed') {
      summary.failed += 1
      continue
    }
    const draft = draftFromSms(parsed.value, accounts)
    if (draft === undefined) {
      summary.ignored += 1
      continue
    }
    // Banks often send the same alert twice, and both the bank and the UPI app may notify.
    const batchKey = draft.externalRef ?? `${draft.type}:${draft.amount}:${Math.round(draft.occurredAt / 60000)}`
    if (seenRefs.has(batchKey) || findLikelyDuplicate({ amount: draft.amount, type: draft.type, occurredAt: draft.occurredAt, merchant: draft.merchant, accountId: draft.accountId, externalRef: draft.externalRef }) !== undefined) {
      summary.duplicates += 1
      continue
    }
    seenRefs.add(batchKey)
    drafts.push(draft)
  }
  const merged = mergeOwnTransfers(drafts)
  summary.transfers = merged.merged
  summary.added = await insertTransactionsBatch(merged.drafts)
  return summary
}

/** Pending entries detected from SMS that the user has not confirmed yet. */
export function pendingSmsCount(): number {
  return query<{ count: number }>("SELECT COUNT(*) AS count FROM transactions WHERE source = 'sms' AND status = 'pending'")[0]?.count ?? 0
}

/** Deletes every SMS-detected entry still waiting for review. Confirmed ones belong to the user and stay. */
export function deletePendingSmsTransactions(): number {
  const ids = query<{ id: string }>("SELECT id FROM transactions WHERE source = 'sms' AND status = 'pending'").map((row) => row.id)
  return ids.length === 0 ? 0 : deleteTransactions(ids)
}
