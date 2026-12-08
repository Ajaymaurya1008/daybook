import { detectStatementColumns, merchantFromNarration, parseCsv, parseStatementAmount, parseStatementDate, readStatement, type StatementColumns } from '../lib/csv'
import { toPaise } from '../domain/money'
import { paymentMethodFromText } from '../domain/sms'
import { paymentMethodLabels, sourceLabels, type PaymentMethod, type TransactionSource, type TransactionType } from '../domain/types'
import { type BackupFile, validateBackup } from './backup'
import { getSchemaVersion, notifyChanged, query, run, scalar, transaction, type SqlParam } from './db'
import { ensureDefaultCategories, invalidateCategoryCache, listAccounts, listCategories } from './entities'
import { newId } from './ids'
import { mergeOwnTransfers } from './ownTransfers'
import { findLikelyDuplicate, insertTransactionsBatch, setSplits, suggestCategoryFor, validateDraft, type TransactionDraft } from './transactions'

/**
 * Imports never write anything until the user has reviewed a preview. Each row becomes a
 * candidate with a duplicate check against existing records; duplicates start excluded and the
 * user decides. Commits run in chunks so progress can be shown for large files.
 */
export interface ImportCandidate {
  row: number
  draft: TransactionDraft
  splits?: { categoryId: string; amount: number; note: string }[]
  duplicate?: { id: string; merchant: string; occurredAt: number; reason: string }
  include: boolean
}

export interface ImportPlan {
  kind: 'statement' | 'daybook'
  candidates: ImportCandidate[]
  skipped: { row: number; reason: string }[]
  /** Plain-language description of how the columns were read, shown in the preview. */
  mapping: string
}

export type ImportFile =
  | { kind: 'backup'; backup: BackupFile }
  | { kind: 'csv'; rows: string[][]; daybook: boolean; statement?: { headerRow: number; columns: StatementColumns } }
  | { kind: 'error'; reason: string }

const DAYBOOK_COLUMNS = ['Date', 'Type', 'Amount', 'Category', 'Merchant', 'Account', 'Daybook ID']

/** Identifies a file's contents. JSON must be a valid Daybook backup; CSV may be a statement or a Daybook export. */
export function identifyImport(text: string, fileName: string): ImportFile {
  const trimmed = text.trimStart()
  if (fileName.toLowerCase().endsWith('.json') || trimmed.startsWith('{')) {
    let value: unknown
    try {
      value = JSON.parse(trimmed)
    } catch {
      return { kind: 'error', reason: 'This JSON file could not be read. It may be incomplete.' }
    }
    const result = validateBackup(value)
    return result.ok ? { kind: 'backup', backup: result.backup } : { kind: 'error', reason: result.reason }
  }
  const rows = parseCsv(text)
  if (rows.length < 2) return { kind: 'error', reason: 'This file has no rows to import.' }
  const firstRow = rows[0]!.map((cell) => cell.trim())
  if (DAYBOOK_COLUMNS.every((column) => firstRow.includes(column))) return { kind: 'csv', rows, daybook: true }
  const statement = detectStatementColumns(rows)
  if (statement === undefined) {
    return { kind: 'error', reason: 'No date, description and amount columns were found. Export the statement as CSV from your bank and try again.' }
  }
  return { kind: 'csv', rows, daybook: false, statement }
}

function describeDuplicate(draft: TransactionDraft): ImportCandidate['duplicate'] {
  const match = findLikelyDuplicate({ amount: draft.amount, type: draft.type, occurredAt: draft.occurredAt, merchant: draft.merchant, accountId: draft.accountId, externalRef: draft.externalRef })
  if (match === undefined) return undefined
  const sameRef = draft.externalRef !== null && match.externalRef === draft.externalRef
  return { id: match.id, merchant: match.merchant, occurredAt: match.occurredAt, reason: sameRef ? 'Same reference number' : 'Same amount and merchant within a day and a half' }
}

/** Builds a preview of a bank statement for one account. */
export function planStatementImport(rows: string[][], headerRow: number, columns: StatementColumns, accountId: string): ImportPlan {
  const { lines, skipped } = readStatement(rows, headerRow, columns)
  const seenRefs = new Set<string>()
  const candidates = lines.map((line): ImportCandidate => {
    const type: TransactionType = line.amount < 0 ? 'expense' : 'income'
    const merchant = merchantFromNarration(line.description)
    const suggestion = suggestCategoryFor({ merchant, note: line.description, type, source: 'import' })
    const draft: TransactionDraft = {
      type,
      amount: toPaise(Math.abs(line.amount)),
      categoryId: suggestion?.categoryId ?? null,
      accountId,
      toAccountId: null,
      occurredAt: line.occurredAt,
      merchant,
      note: line.description,
      tags: [],
      paymentMethod: paymentMethodFromText(line.description),
      source: 'import',
      status: 'confirmed',
      reimbursable: false,
      receiptPath: null,
      externalRef: line.reference.length > 0 ? line.reference : null,
    }
    // A reference repeated inside the same file is a duplicate row in the statement itself.
    const repeated = draft.externalRef !== null && seenRefs.has(draft.externalRef)
    if (draft.externalRef !== null) seenRefs.add(draft.externalRef)
    const duplicate = repeated ? { id: '', merchant, occurredAt: line.occurredAt, reason: 'Repeated in this file' } : describeDuplicate(draft)
    return { row: line.row, draft, duplicate, include: duplicate === undefined }
  })
  const names: string[] = []
  const header = rows[headerRow]!
  const name = (index: number | undefined) => (index === undefined ? undefined : `“${header[index]?.trim()}”`)
  names.push(`date from ${name(columns.date)}`, `description from ${name(columns.description)}`)
  if (columns.debit !== undefined || columns.credit !== undefined) names.push(`money out from ${name(columns.debit) ?? '—'}, money in from ${name(columns.credit) ?? '—'}`)
  else names.push(`amount from ${name(columns.amount)}`)
  return { kind: 'statement', candidates, skipped, mapping: `Read ${names.join(', ')}.` }
}

/** Builds a preview of a CSV previously exported by Daybook, keeping its IDs where they are free. */
export function planDaybookImport(rows: string[][], fallbackAccountId: string): ImportPlan {
  const header = rows[0]!.map((cell) => cell.trim())
  const column = (name: string) => header.indexOf(name)
  const at = (cells: string[], name: string) => (column(name) >= 0 ? (cells[column(name)] ?? '').trim() : '')
  const categoriesByName = new Map(listCategories().map((category) => [category.name.toLowerCase(), category.id]))
  const accountsByName = new Map(listAccounts(true).map((account) => [account.name.toLowerCase(), account.id]))
  const methods = new Map(Object.entries(paymentMethodLabels).map(([key, label]) => [label.toLowerCase(), key as PaymentMethod]))
  const sources = new Map(Object.entries(sourceLabels).map(([key, label]) => [label.toLowerCase(), key as TransactionSource]))
  const skipped: { row: number; reason: string }[] = []
  const candidates: ImportCandidate[] = []
  const missingCategories = new Set<string>()
  rows.slice(1).forEach((cells, index) => {
    const row = index + 2
    const date = parseStatementDate(at(cells, 'Date'))
    const amount = parseStatementAmount(at(cells, 'Amount'))
    const type = at(cells, 'Type') as TransactionType
    if (date === undefined) return skipped.push({ row, reason: 'No readable date' })
    if (amount === undefined || amount === 0) return skipped.push({ row, reason: 'No amount' })
    if (!['expense', 'income', 'transfer'].includes(type)) return skipped.push({ row, reason: `Unknown type “${at(cells, 'Type')}”` })
    // Keep the exported time of day when present.
    const time = at(cells, 'Time').match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i)
    let occurredAt = date
    if (time !== null) {
      const hours = (Number(time[1]) % 12) + (time[3]!.toUpperCase() === 'PM' ? 12 : 0)
      const day = new Date(date)
      day.setHours(hours, Number(time[2]), 0, 0)
      occurredAt = day.getTime()
    }
    const categoryName = at(cells, 'Category')
    const categoryId = categoriesByName.get(categoryName.toLowerCase()) ?? null
    if (categoryId === null && categoryName.length > 0 && categoryName !== 'Uncategorised' && categoryName !== 'Transfer') missingCategories.add(categoryName)
    const accountId = accountsByName.get(at(cells, 'Account').toLowerCase()) ?? fallbackAccountId
    const toAccountId = type === 'transfer' ? (accountsByName.get(at(cells, 'To account').toLowerCase()) ?? null) : null
    if (type === 'transfer' && toAccountId === null) return skipped.push({ row, reason: `Transfer to an unknown account “${at(cells, 'To account')}”` })
    const id = at(cells, 'Daybook ID')
    const idTaken = id.length > 0 && (scalar<number>('SELECT COUNT(*) FROM transactions WHERE id = ?', [id]) ?? 0) > 0
    const draft: TransactionDraft = {
      id: id.length > 0 && !idTaken ? id : undefined,
      type,
      amount: toPaise(Math.abs(amount)),
      categoryId: type === 'transfer' ? null : categoryId,
      accountId,
      toAccountId,
      occurredAt,
      merchant: at(cells, 'Merchant'),
      note: at(cells, 'Note'),
      tags: at(cells, 'Tags').split(',').map((tag) => tag.trim()).filter((tag) => tag.length > 0),
      paymentMethod: methods.get(at(cells, 'Payment method').toLowerCase()) ?? 'other',
      source: sources.get(at(cells, 'Source').toLowerCase()) ?? 'import',
      status: at(cells, 'Status') === 'pending' ? 'pending' : 'confirmed',
      reimbursable: at(cells, 'Reimbursable') === 'yes',
      receiptPath: null,
      externalRef: at(cells, 'Reference').length > 0 ? at(cells, 'Reference') : null,
    }
    const splits = at(cells, 'Splits')
      .split(';')
      .map((part) => part.trim().match(/^(.+):\s*([\d.]+)$/))
      .filter((match): match is RegExpMatchArray => match !== null)
      .map((match) => ({ categoryId: categoriesByName.get(match[1]!.trim().toLowerCase()) ?? '', amount: toPaise(Number(match[2])), note: '' }))
    const validSplits = splits.length > 1 && splits.every((part) => part.categoryId.length > 0) && splits.reduce((sum, part) => sum + part.amount, 0) === draft.amount ? splits : undefined
    const duplicate = idTaken ? { id, merchant: draft.merchant, occurredAt, reason: 'Already in Daybook (same ID)' } : describeDuplicate(draft)
    candidates.push({ row, draft, splits: validSplits, duplicate, include: duplicate === undefined })
  })
  const extra = missingCategories.size > 0 ? ` Categories not found here are left uncategorised: ${[...missingCategories].slice(0, 5).join(', ')}.` : ''
  return { kind: 'daybook', candidates, skipped, mapping: `Daybook export: names, IDs, splits and tags are restored.${extra}` }
}

export interface ImportSummary {
  imported: number
  skippedDuplicates: number
  failed: { row: number; reason: string }[]
}

/** Inserts the included candidates in chunks, reporting progress after each chunk. */
export async function commitImport(plan: ImportPlan, onProgress: (done: number, total: number) => void, chunkSize = 400): Promise<ImportSummary> {
  const included = plan.candidates.filter((candidate) => candidate.include)
  const failed: { row: number; reason: string }[] = []
  const valid = included.filter((candidate) => {
    const problem = validateDraft(candidate.draft)
    if (problem !== undefined) failed.push({ row: candidate.row, reason: problem })
    return problem === undefined
  })
  // IDs are assigned up front so splits can be attached after the batch insert.
  for (const candidate of valid) {
    if (candidate.draft.id === undefined) candidate.draft = { ...candidate.draft, id: newId('t_') }
  }
  // A statement row paying your own card or wallet becomes a transfer when its other side is known.
  if (plan.kind === 'statement') {
    const merged = mergeOwnTransfers(valid.map((candidate) => candidate.draft))
    const kept = new Set(merged.drafts.map((draft) => draft.id))
    const transfers = new Map(merged.drafts.map((draft) => [draft.id, draft]))
    for (let index = valid.length - 1; index >= 0; index--) {
      const candidate = valid[index]!
      if (!kept.has(candidate.draft.id)) valid.splice(index, 1)
      else candidate.draft = transfers.get(candidate.draft.id)!
    }
  }
  let imported = 0
  onProgress(0, valid.length)
  for (let start = 0; start < valid.length; start += chunkSize) {
    const chunk = valid.slice(start, start + chunkSize)
    imported += await insertTransactionsBatch(chunk.map((candidate) => candidate.draft))
    onProgress(Math.min(valid.length, start + chunk.length), valid.length)
  }
  for (const candidate of valid) {
    if (candidate.splits === undefined) continue
    try {
      setSplits(candidate.draft.id!, candidate.splits)
    } catch (error) {
      failed.push({ row: candidate.row, reason: `Imported without splits: ${(error as Error).message}` })
    }
  }
  return { imported, skippedDuplicates: plan.candidates.length - included.length, failed }
}

/**
 * Adds records from a backup that are not already here, matched by ID. Existing records are
 * never changed, so a merge cannot lose data.
 */
export function mergeBackup(backup: BackupFile): { added: Record<string, number>; total: number } {
  const added: Record<string, number> = {}
  let total = 0
  transaction(() => {
    for (const [table, rows] of Object.entries(backup.data)) {
      const columns = new Set(query<{ name: string }>(`PRAGMA table_info(${table})`).map((column) => column.name))
      let count = 0
      for (const row of rows) {
        const keys = Object.keys(row).filter((key) => columns.has(key))
        if (keys.length === 0) continue
        const result = run(`INSERT OR IGNORE INTO ${table} (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`, keys.map((key) => (row[key] ?? null) as SqlParam))
        count += result.changes
      }
      added[table] = count
      total += count
    }
    run("INSERT INTO transactions_fts (transactions_fts) VALUES ('rebuild')")
  })
  invalidateCategoryCache()
  ensureDefaultCategories()
  notifyChanged('transactions', 'accounts', 'categories', 'budgets', 'goals', 'recurring', 'rules')
  return { added, total }
}

export function backupSummary(backup: BackupFile): string {
  const date = new Date(backup.createdAt)
  const newer = backup.schemaVersion < getSchemaVersion() ? ' Made by an older version; it will be upgraded on restore.' : ''
  const images = Object.keys(backup.attachments ?? {}).length
  const withImages = images > 0 ? ` Includes ${images} bill ${images === 1 ? 'image' : 'images'}.` : ''
  return `${backup.counts.transactions} transactions, ${backup.counts.accounts} accounts, ${backup.counts.budgets} budgets and ${backup.counts.goals} goals, saved ${date.getDate()}/${date.getMonth() + 1}/${date.getFullYear()}.${withImages}${newer}`
}
