import { merchantKey, suggestCategory, type CategoryHistory, type CategorySuggestion } from '../domain/categorize'
import type { Paise } from '../domain/money'
import type {
  PaymentMethod,
  Transaction,
  TransactionSource,
  TransactionSplit,
  TransactionStatus,
  TransactionType,
} from '../domain/types'
import { db, notifyChanged, query, queryAsync, run, scalar, transaction, type SqlParam } from './db'
import { newId } from './ids'

interface TransactionRow {
  id: string
  type: TransactionType
  amount: number
  currency: string
  category_id: string | null
  account_id: string
  to_account_id: string | null
  occurred_at: number
  merchant: string
  note: string
  tags: string
  payment_method: PaymentMethod
  source: TransactionSource
  status: TransactionStatus
  reimbursable: number
  receipt_path: string | null
  external_ref: string | null
  is_sample: number
  created_at: number
  updated_at: number
}

const columns =
  'id, type, amount, currency, category_id, account_id, to_account_id, occurred_at, merchant, note, tags, payment_method, source, status, reimbursable, receipt_path, external_ref, is_sample, created_at, updated_at'

function parseTags(text: string): string[] {
  try {
    const value = JSON.parse(text) as unknown
    return Array.isArray(value) ? value.filter((tag): tag is string => typeof tag === 'string') : []
  } catch {
    return []
  }
}

export function toTransaction(row: TransactionRow): Transaction {
  return {
    id: row.id,
    type: row.type,
    amount: row.amount,
    currency: row.currency,
    categoryId: row.category_id,
    accountId: row.account_id,
    toAccountId: row.to_account_id,
    occurredAt: row.occurred_at,
    merchant: row.merchant,
    note: row.note,
    tags: parseTags(row.tags),
    paymentMethod: row.payment_method,
    source: row.source,
    status: row.status,
    reimbursable: row.reimbursable === 1,
    receiptPath: row.receipt_path,
    externalRef: row.external_ref,
    isSample: row.is_sample === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

export type TransactionDraft = Omit<Transaction, 'id' | 'createdAt' | 'updatedAt' | 'currency' | 'isSample'> & {
  id?: string
  currency?: string
  isSample?: boolean
}

function rowParams(draft: TransactionDraft, id: string, now: number, createdAt: number): SqlParam[] {
  return [
    id,
    draft.type,
    Math.round(draft.amount),
    draft.currency ?? 'INR',
    draft.type === 'transfer' ? null : draft.categoryId,
    draft.accountId,
    draft.type === 'transfer' ? draft.toAccountId : null,
    draft.occurredAt,
    draft.merchant.trim(),
    merchantKey(draft.merchant),
    draft.note.trim(),
    JSON.stringify(draft.tags),
    draft.paymentMethod,
    draft.source,
    draft.status,
    draft.reimbursable ? 1 : 0,
    draft.receiptPath,
    draft.externalRef,
    draft.isSample === true ? 1 : 0,
    createdAt,
    now,
  ]
}

const insertSql = `INSERT INTO transactions (id, type, amount, currency, category_id, account_id, to_account_id, occurred_at, merchant, merchant_key, note, tags, payment_method, source, status, reimbursable, receipt_path, external_ref, is_sample, created_at, updated_at)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`

export function validateDraft(draft: TransactionDraft): string | undefined {
  if (!Number.isFinite(draft.amount) || draft.amount <= 0) return 'Enter an amount greater than zero.'
  if (draft.amount > 1e13) return 'That amount is too large.'
  if (draft.accountId.length === 0) return 'Choose an account.'
  if (draft.type === 'transfer') {
    if (draft.toAccountId === null) return 'Choose the account the money moved to.'
    if (draft.toAccountId === draft.accountId) return 'A transfer needs two different accounts.'
  }
  if (!Number.isFinite(draft.occurredAt)) return 'Choose a valid date.'
  return undefined
}

export function createTransaction(draft: TransactionDraft): Transaction {
  const problem = validateDraft(draft)
  if (problem !== undefined) throw new Error(problem)
  const now = Date.now()
  const id = draft.id ?? newId('t_')
  run(insertSql, rowParams(draft, id, now, now))
  notifyChanged('transactions')
  return getTransaction(id)!
}

/** Inserts many transactions in one native batch. Used by imports, sample data and stress tests. */
export async function insertTransactionsBatch(drafts: TransactionDraft[]): Promise<number> {
  if (drafts.length === 0) return 0
  const now = Date.now()
  const sets = drafts.map((draft) => rowParams(draft, draft.id ?? newId('t_'), now, now))
  const count = await db().executeBatchAsync(insertSql, sets)
  notifyChanged('transactions')
  return count
}

export function updateTransaction(id: string, draft: TransactionDraft): Transaction {
  const problem = validateDraft(draft)
  if (problem !== undefined) throw new Error(problem)
  const existing = getTransaction(id)
  if (existing === undefined) throw new Error('This transaction no longer exists.')
  const now = Date.now()
  const params = rowParams(draft, id, now, existing.createdAt)
  run(
    `UPDATE transactions SET type = ?, amount = ?, currency = ?, category_id = ?, account_id = ?, to_account_id = ?, occurred_at = ?, merchant = ?, merchant_key = ?, note = ?, tags = ?, payment_method = ?, source = ?, status = ?, reimbursable = ?, receipt_path = ?, external_ref = ?, is_sample = ?, updated_at = ? WHERE id = ?`,
    [...params.slice(1, 19), now, id],
  )
  if (existing.categoryId !== draft.categoryId && draft.categoryId !== null && draft.type !== 'transfer') {
    learnCategory(draft.merchant, draft.categoryId)
  }
  notifyChanged('transactions')
  return getTransaction(id)!
}

export function getTransaction(id: string): Transaction | undefined {
  const rows = query<TransactionRow>(`SELECT ${columns} FROM transactions WHERE id = ?`, [id])
  return rows[0] === undefined ? undefined : toTransaction(rows[0])
}

export function deleteTransactions(ids: string[]): number {
  if (ids.length === 0) return 0
  const placeholders = ids.map(() => '?').join(',')
  const { changes } = run(`DELETE FROM transactions WHERE id IN (${placeholders})`, ids)
  notifyChanged('transactions')
  return changes
}

export function duplicateTransaction(id: string): Transaction {
  const original = getTransaction(id)
  if (original === undefined) throw new Error('This transaction no longer exists.')
  const copy = createTransaction({
    ...original,
    id: undefined,
    occurredAt: Date.now(),
    source: 'manual',
    status: 'confirmed',
    externalRef: null,
    receiptPath: null,
    isSample: false,
  })
  const splits = getSplits(id)
  if (splits.length > 0) setSplits(copy.id, splits.map(({ categoryId, amount, note }) => ({ categoryId, amount, note })))
  return copy
}

/** Applies the same change to many transactions. Used by bulk editing. */
export function bulkUpdate(ids: string[], change: { categoryId?: string; accountId?: string; reimbursable?: boolean; status?: TransactionStatus }): number {
  if (ids.length === 0) return 0
  const sets: string[] = []
  const params: SqlParam[] = []
  if (change.categoryId !== undefined) {
    sets.push("category_id = CASE WHEN type = 'transfer' THEN NULL ELSE ? END")
    params.push(change.categoryId)
  }
  if (change.accountId !== undefined) {
    sets.push('account_id = ?')
    params.push(change.accountId)
  }
  if (change.reimbursable !== undefined) {
    sets.push('reimbursable = ?')
    params.push(change.reimbursable ? 1 : 0)
  }
  if (change.status !== undefined) {
    sets.push('status = ?')
    params.push(change.status)
  }
  if (sets.length === 0) return 0
  sets.push('updated_at = ?')
  params.push(Date.now())
  const placeholders = ids.map(() => '?').join(',')
  const { changes } = transaction(() => {
    const result = run(`UPDATE transactions SET ${sets.join(', ')} WHERE id IN (${placeholders})`, [...params, ...ids])
    if (change.categoryId !== undefined) {
      const merchants = query<{ merchant: string }>(`SELECT DISTINCT merchant FROM transactions WHERE id IN (${placeholders}) AND type <> 'transfer'`, ids)
      for (const { merchant } of merchants) learnCategory(merchant, change.categoryId, false)
    }
    return result
  })
  notifyChanged('transactions', 'rules')
  return changes
}

export function confirmTransactions(ids: string[]): void {
  bulkUpdate(ids, { status: 'confirmed' })
}

// Splits ---------------------------------------------------------------------------------------

export function getSplits(transactionId: string): TransactionSplit[] {
  return query<{ id: string; transaction_id: string; category_id: string; amount: number; note: string }>(
    'SELECT id, transaction_id, category_id, amount, note FROM transaction_splits WHERE transaction_id = ? ORDER BY amount DESC',
    [transactionId],
  ).map((row) => ({ id: row.id, transactionId: row.transaction_id, categoryId: row.category_id, amount: row.amount, note: row.note }))
}

/** Replaces the splits of a transaction. The parts must add up to the transaction amount exactly. */
export function setSplits(transactionId: string, parts: { categoryId: string; amount: Paise; note: string }[]): void {
  const parent = getTransaction(transactionId)
  if (parent === undefined) throw new Error('This transaction no longer exists.')
  if (parent.type === 'transfer') throw new Error('Transfers cannot be split across categories.')
  if (parts.length > 0) {
    const total = parts.reduce((sum, part) => sum + part.amount, 0)
    if (total !== parent.amount) throw new Error('Split amounts must add up to the transaction total.')
    if (parts.some((part) => part.amount <= 0)) throw new Error('Each split needs an amount greater than zero.')
  }
  transaction(() => {
    run('DELETE FROM transaction_splits WHERE transaction_id = ?', [transactionId])
    for (const part of parts) {
      run('INSERT INTO transaction_splits (id, transaction_id, category_id, amount, note) VALUES (?, ?, ?, ?, ?)', [
        newId('s_'),
        transactionId,
        part.categoryId,
        part.amount,
        part.note,
      ])
    }
  })
  notifyChanged('transactions')
}

export function splitCount(transactionId: string): number {
  return scalar<number>('SELECT COUNT(*) FROM transaction_splits WHERE transaction_id = ?', [transactionId]) ?? 0
}

// Query ----------------------------------------------------------------------------------------

export type SortOrder = 'newest' | 'oldest' | 'largest' | 'smallest'

export interface TransactionFilter {
  search?: string
  types?: TransactionType[]
  categoryIds?: string[]
  accountIds?: string[]
  paymentMethods?: PaymentMethod[]
  from?: number
  to?: number
  minAmount?: Paise
  maxAmount?: Paise
  status?: TransactionStatus
  reimbursableOnly?: boolean
  merchantKey?: string
  sort?: SortOrder
  limit?: number
}

/** Turns free text into an FTS5 prefix query. Quotes every token so punctuation cannot break the syntax. */
function ftsQuery(search: string): string | undefined {
  const tokens = search
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((token) => token.length > 0)
  if (tokens.length === 0) return undefined
  return tokens.map((token) => `"${token.replace(/"/g, '')}"*`).join(' ')
}

function buildWhere(filter: TransactionFilter): { where: string; params: SqlParam[] } {
  const clauses: string[] = []
  const params: SqlParam[] = []
  const search = filter.search?.trim()
  if (search !== undefined && search.length > 0) {
    const amountSearch = Number(search.replace(/[₹,\s]/g, ''))
    const fts = ftsQuery(search)
    if (Number.isFinite(amountSearch) && amountSearch > 0 && /^[₹\d,.\s]+$/.test(search)) {
      clauses.push('t.amount = ?')
      params.push(Math.round(amountSearch * 100))
    } else if (fts !== undefined) {
      clauses.push('t.rowid IN (SELECT rowid FROM transactions_fts WHERE transactions_fts MATCH ?)')
      params.push(fts)
    }
  }
  const inList = (column: string, values: readonly string[] | undefined) => {
    if (values === undefined || values.length === 0) return
    clauses.push(`${column} IN (${values.map(() => '?').join(',')})`)
    params.push(...values)
  }
  inList('t.type', filter.types)
  inList('t.account_id', filter.accountIds)
  inList('t.payment_method', filter.paymentMethods)
  if (filter.categoryIds !== undefined && filter.categoryIds.length > 0) {
    const marks = filter.categoryIds.map(() => '?').join(',')
    clauses.push(`(t.category_id IN (${marks}) OR t.id IN (SELECT transaction_id FROM transaction_splits WHERE category_id IN (${marks})))`)
    params.push(...filter.categoryIds, ...filter.categoryIds)
  }
  if (filter.from !== undefined) {
    clauses.push('t.occurred_at >= ?')
    params.push(filter.from)
  }
  if (filter.to !== undefined) {
    clauses.push('t.occurred_at <= ?')
    params.push(filter.to)
  }
  if (filter.minAmount !== undefined) {
    clauses.push('t.amount >= ?')
    params.push(filter.minAmount)
  }
  if (filter.maxAmount !== undefined) {
    clauses.push('t.amount <= ?')
    params.push(filter.maxAmount)
  }
  if (filter.status !== undefined) {
    clauses.push('t.status = ?')
    params.push(filter.status)
  }
  if (filter.reimbursableOnly === true) clauses.push('t.reimbursable = 1')
  if (filter.merchantKey !== undefined) {
    clauses.push('t.merchant_key = ?')
    params.push(filter.merchantKey)
  }
  return { where: clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '', params }
}

const orderBy: Record<SortOrder, string> = {
  newest: 't.occurred_at DESC, t.created_at DESC',
  oldest: 't.occurred_at ASC, t.created_at ASC',
  largest: 't.amount DESC, t.occurred_at DESC',
  smallest: 't.amount ASC, t.occurred_at DESC',
}

const prefixedColumns = columns
  .split(', ')
  .map((column) => `t.${column}`)
  .join(', ')

export async function findTransactions(filter: TransactionFilter = {}): Promise<Transaction[]> {
  const { where, params } = buildWhere(filter)
  const limit = filter.limit !== undefined ? `LIMIT ${Math.floor(filter.limit)}` : ''
  const rows = await queryAsync<TransactionRow>(`SELECT ${prefixedColumns} FROM transactions t ${where} ORDER BY ${orderBy[filter.sort ?? 'newest']} ${limit}`, params)
  return rows.map(toTransaction)
}

export function findTransactionsSync(filter: TransactionFilter = {}): Transaction[] {
  const { where, params } = buildWhere(filter)
  const limit = filter.limit !== undefined ? `LIMIT ${Math.floor(filter.limit)}` : ''
  return query<TransactionRow>(`SELECT ${prefixedColumns} FROM transactions t ${where} ORDER BY ${orderBy[filter.sort ?? 'newest']} ${limit}`, params).map(toTransaction)
}

export function summarize(filter: TransactionFilter = {}): { count: number; income: Paise; expense: Paise } {
  const { where, params } = buildWhere(filter)
  const row = query<{ count: number; income: number | null; expense: number | null }>(
    `SELECT COUNT(*) AS count,
            SUM(CASE WHEN t.type = 'income' THEN t.amount END) AS income,
            SUM(CASE WHEN t.type = 'expense' THEN t.amount END) AS expense
     FROM transactions t ${where}`,
    params,
  )[0]
  return { count: row?.count ?? 0, income: row?.income ?? 0, expense: row?.expense ?? 0 }
}

export function countTransactions(): number {
  return scalar<number>('SELECT COUNT(*) FROM transactions') ?? 0
}

export function pendingTransactions(): Transaction[] {
  return findTransactionsSync({ status: 'pending', sort: 'newest' })
}

// Categorisation learning ----------------------------------------------------------------------

export function learnCategory(merchant: string, categoryId: string, notify = true): void {
  const key = merchantKey(merchant)
  if (key.length === 0) return
  run(
    `INSERT INTO category_rules (merchant_key, category_id, hits, updated_at) VALUES (?, ?, 1, ?)
     ON CONFLICT(merchant_key) DO UPDATE SET category_id = excluded.category_id, hits = hits + 1, updated_at = excluded.updated_at`,
    [key, categoryId, Date.now()],
  )
  if (notify) notifyChanged('rules')
}

export function forgetCategoryRule(key: string): void {
  run('DELETE FROM category_rules WHERE merchant_key = ?', [key])
  notifyChanged('rules')
}

export function listCategoryRules(): { merchantKey: string; categoryId: string; hits: number }[] {
  return query<{ merchant_key: string; category_id: string; hits: number }>(
    'SELECT merchant_key, category_id, hits FROM category_rules ORDER BY updated_at DESC',
  ).map((row) => ({ merchantKey: row.merchant_key, categoryId: row.category_id, hits: row.hits }))
}

export const databaseCategoryHistory: CategoryHistory = {
  learnedRule(key) {
    return scalar<string>('SELECT category_id FROM category_rules WHERE merchant_key = ?', [key])
  },
  mostFrequent(key) {
    const rows = query<{ category_id: string; count: number; total: number }>(
      `SELECT category_id, COUNT(*) AS count, (SELECT COUNT(*) FROM transactions WHERE merchant_key = ? AND status = 'confirmed' AND category_id IS NOT NULL) AS total
       FROM transactions WHERE merchant_key = ? AND status = 'confirmed' AND category_id IS NOT NULL
       GROUP BY category_id ORDER BY count DESC LIMIT 1`,
      [key, key],
    )
    const row = rows[0]
    if (row === undefined || row.total === 0) return undefined
    return { categoryId: row.category_id, count: row.count, share: row.count / row.total }
  },
}

export function suggestCategoryFor(input: { merchant: string; note?: string; type: TransactionType; source?: TransactionSource }): CategorySuggestion | undefined {
  return suggestCategory(input, databaseCategoryHistory)
}

// Duplicate detection --------------------------------------------------------------------------

/**
 * Finds an existing transaction that is probably the same real-world payment: the same external
 * reference, or the same amount and direction within a short window from the same merchant or
 * account. Used before saving detected, scanned or imported transactions.
 */
export function findLikelyDuplicate(candidate: { amount: Paise; type: TransactionType; occurredAt: number; merchant: string; accountId?: string; externalRef?: string | null }, windowMs = 36 * 60 * 60 * 1000): Transaction | undefined {
  if (candidate.externalRef !== undefined && candidate.externalRef !== null && candidate.externalRef.length > 0) {
    const byRef = query<TransactionRow>(`SELECT ${columns} FROM transactions WHERE external_ref = ? LIMIT 1`, [candidate.externalRef])
    if (byRef[0] !== undefined) return toTransaction(byRef[0])
  }
  const key = merchantKey(candidate.merchant)
  const rows = query<TransactionRow>(
    `SELECT ${columns} FROM transactions
     WHERE amount = ? AND type = ? AND occurred_at BETWEEN ? AND ?
       AND (merchant_key = ? OR (? <> '' AND account_id = ?))
     ORDER BY ABS(occurred_at - ?) LIMIT 1`,
    [
      candidate.amount,
      candidate.type,
      candidate.occurredAt - windowMs,
      candidate.occurredAt + windowMs,
      key,
      candidate.accountId ?? '',
      candidate.accountId ?? '',
      candidate.occurredAt,
    ],
  )
  return rows[0] === undefined ? undefined : toTransaction(rows[0])
}

/** Groups of confirmed transactions that look like accidental duplicates of each other. */
export function findDuplicateGroups(limit = 20): Transaction[][] {
  const rows = query<TransactionRow & { group_key: string }>(
    `SELECT ${prefixedColumns}, t.amount || '|' || t.merchant_key || '|' || (t.occurred_at / 3600000) AS group_key
     FROM transactions t
     JOIN (
       SELECT amount, merchant_key, occurred_at / 3600000 AS hour
       FROM transactions WHERE type <> 'transfer'
       GROUP BY amount, merchant_key, occurred_at / 3600000 HAVING COUNT(*) > 1
       LIMIT ?
     ) d ON d.amount = t.amount AND d.merchant_key = t.merchant_key AND d.hour = t.occurred_at / 3600000
     ORDER BY t.occurred_at DESC`,
    [limit],
  )
  const groups = new Map<string, Transaction[]>()
  for (const row of rows) {
    const list = groups.get(row.group_key) ?? []
    list.push(toTransaction(row))
    groups.set(row.group_key, list)
  }
  return [...groups.values()]
}

export function allTags(): string[] {
  const rows = query<{ tags: string }>("SELECT DISTINCT tags FROM transactions WHERE tags <> '[]'")
  const set = new Set<string>()
  for (const row of rows) for (const tag of parseTags(row.tags)) set.add(tag)
  return [...set].sort()
}

export function recentMerchants(type: TransactionType, limit = 8): { merchant: string; categoryId: string | null; amount: Paise }[] {
  return query<{ merchant: string; category_id: string | null; amount: number }>(
    `SELECT merchant, category_id, amount FROM transactions
     WHERE type = ? AND merchant <> '' AND status = 'confirmed'
     GROUP BY merchant_key ORDER BY MAX(occurred_at) DESC LIMIT ?`,
    [type, limit],
  ).map((row) => ({ merchant: row.merchant, categoryId: row.category_id, amount: row.amount }))
}

/** Number of split parts per transaction, for list rows. Only split transactions are present. */
export function splitCounts(): Map<string, number> {
  const rows = query<{ transaction_id: string; count: number }>('SELECT transaction_id, COUNT(*) AS count FROM transaction_splits GROUP BY transaction_id')
  return new Map(rows.map((row) => [row.transaction_id, row.count]))
}

/**
 * Deletes transactions and returns a function that restores them exactly (same ids, splits and
 * timestamps), which powers the Undo action after a delete.
 */
export function deleteWithUndo(ids: string[]): { deleted: number; undo: () => Promise<void> } {
  const snapshot = ids
    .map((id) => {
      const item = getTransaction(id)
      return item === undefined ? undefined : { item, splits: getSplits(id) }
    })
    .filter((entry) => entry !== undefined)
  const deleted = deleteTransactions(ids)
  return {
    deleted,
    undo: async () => {
      await insertTransactionsBatch(snapshot.map(({ item }) => ({ ...item })))
      for (const { item, splits } of snapshot) {
        if (splits.length > 0) setSplits(item.id, splits.map(({ categoryId, amount, note }) => ({ categoryId, amount, note })))
      }
      notifyChanged('transactions')
    },
  }
}
