import { toCsv } from '../lib/csv'
import { createPdf, type PdfTable } from '../lib/pdf'
import { createXlsx, type Cell } from '../lib/zip'
import { isoDate, longDate, timeOfDay, type DateRange } from '../domain/dates'
import { formatMoney, type Paise } from '../domain/money'
import { paymentMethodLabels, sourceLabels, type Transaction } from '../domain/types'
import { exportsDirectory, fileSize, writeFile } from '../platform/files'
import { categoryBreakdown, totalsFor } from './analytics'
import { createBackup } from './backup'
import { query } from './db'
import { budgetProgress, categoryMap, listAccounts } from './entities'
import { findTransactions } from './transactions'

export type ExportFormat = 'csv' | 'xlsx' | 'json' | 'pdf'

export interface ExportOptions {
  format: ExportFormat
  /** Undefined exports every transaction. */
  range?: DateRange
  /** Undefined exports every account. */
  accountId?: string
  /** Include pending (unconfirmed) detections. Off by default: they are not part of the user's records yet. */
  includePending?: boolean
}

export interface ExportResult {
  path: string
  fileName: string
  mimeType: string
  /** Transactions written. For JSON, the total of every record in the backup. */
  count: number
  bytes: number
}

export const formatInfo: Record<ExportFormat, { label: string; extension: string; mimeType: string; description: string }> = {
  csv: { label: 'CSV', extension: 'csv', mimeType: 'text/csv', description: 'Opens in any spreadsheet. Can be imported back into Daybook.' },
  xlsx: { label: 'Excel', extension: 'xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', description: 'Transactions, a category summary, budgets and accounts on separate sheets.' },
  json: { label: 'JSON backup', extension: 'json', mimeType: 'application/json', description: 'Everything in Daybook, for a full restore. Ignores the date and account filters.' },
  pdf: { label: 'PDF report', extension: 'pdf', mimeType: 'application/pdf', description: 'A printable statement with totals and every transaction.' },
}

const header = ['Date', 'Time', 'Type', 'Amount', 'Currency', 'Category', 'Merchant', 'Note', 'Account', 'To account', 'Payment method', 'Tags', 'Status', 'Reimbursable', 'Splits', 'Source', 'Reference', 'Daybook ID']

/** Rupees with two decimals, without grouping, so spreadsheets read them as numbers. */
function plainAmount(paise: Paise): string {
  return (paise / 100).toFixed(2)
}

function splitsByTransaction(): Map<string, { categoryId: string; amount: Paise }[]> {
  const map = new Map<string, { categoryId: string; amount: Paise }[]>()
  for (const row of query<{ transaction_id: string; category_id: string; amount: number }>('SELECT transaction_id, category_id, amount FROM transaction_splits')) {
    const list = map.get(row.transaction_id) ?? []
    list.push({ categoryId: row.category_id, amount: row.amount })
    map.set(row.transaction_id, list)
  }
  return map
}

async function loadTransactions(options: ExportOptions): Promise<Transaction[]> {
  return findTransactions({
    from: options.range?.start,
    to: options.range?.end,
    accountIds: options.accountId === undefined ? undefined : [options.accountId],
    status: options.includePending === true ? undefined : 'confirmed',
    sort: 'oldest',
  })
}

function fileStem(options: ExportOptions, now: number): string {
  const range = options.range === undefined ? 'all' : `${isoDate(options.range.start)}_to_${isoDate(options.range.end)}`
  return `Daybook-${range}-exported-${isoDate(now)}`
}

/** One row per transaction, with names resolved, in the same column order for CSV and Excel. */
function transactionRows(transactions: Transaction[]): { text: string[]; amount: number }[] {
  const categories = categoryMap()
  const accounts = new Map(listAccounts(true).map((account) => [account.id, account.name]))
  const splits = splitsByTransaction()
  return transactions.map((item) => {
    const parts = splits.get(item.id)
    const splitText = parts === undefined ? '' : parts.map((part) => `${categories.get(part.categoryId)?.name ?? part.categoryId}: ${plainAmount(part.amount)}`).join('; ')
    const signed = item.type === 'expense' ? -item.amount : item.amount
    return {
      amount: signed / 100,
      text: [
        isoDate(item.occurredAt),
        timeOfDay(item.occurredAt),
        item.type,
        plainAmount(signed),
        item.currency,
        item.type === 'transfer' ? 'Transfer' : (categories.get(item.categoryId ?? '')?.name ?? 'Uncategorised'),
        item.merchant,
        item.note,
        accounts.get(item.accountId) ?? '',
        item.toAccountId === null ? '' : (accounts.get(item.toAccountId) ?? ''),
        paymentMethodLabels[item.paymentMethod],
        item.tags.join(', '),
        item.status,
        item.reimbursable ? 'yes' : 'no',
        splitText,
        sourceLabels[item.source],
        item.externalRef ?? '',
        item.id,
      ],
    }
  })
}

function summaryRange(transactions: Transaction[], options: ExportOptions): DateRange {
  if (options.range !== undefined) return options.range
  const first = transactions[0]?.occurredAt ?? Date.now()
  const last = transactions[transactions.length - 1]?.occurredAt ?? Date.now()
  return { start: first, end: last }
}

function buildXlsx(transactions: Transaction[], options: ExportOptions): Uint8Array {
  const rows = transactionRows(transactions)
  const amountColumn = header.indexOf('Amount')
  const transactionSheet: Cell[][] = [header, ...rows.map((row) => row.text.map((cell, index): Cell => (index === amountColumn ? row.amount : cell)))]
  const range = summaryRange(transactions, options)
  const categories = categoryMap()
  const totals = totalsFor(range, options.accountId === undefined ? undefined : [options.accountId])
  const summary: Cell[][] = [
    ['Summary', ''],
    ['From', isoDate(range.start)],
    ['To', isoDate(range.end)],
    ['Income', totals.income / 100],
    ['Spending', totals.expense / 100],
    ['Net', totals.net / 100],
    ['Transactions', totals.count],
    ['', ''],
    ['Spending by category', 'Amount', 'Share', 'Transactions'],
    ...categoryBreakdown(range).map((row): Cell[] => [categories.get(row.categoryId)?.name ?? row.categoryId, row.amount / 100, Math.round(row.share * 1000) / 10, row.count]),
  ]
  const budgets: Cell[][] = [
    ['Budget', 'Category', 'Period', 'Limit', 'Spent this period', 'Remaining', 'Used %'],
    ...budgetProgress().map((item): Cell[] => [
      item.budget.name,
      item.budget.categoryId === null ? 'All spending' : (categories.get(item.budget.categoryId)?.name ?? ''),
      item.budget.period,
      item.budget.amount / 100,
      item.spent / 100,
      item.remaining / 100,
      Math.round(item.ratio * 1000) / 10,
    ]),
  ]
  const accounts: Cell[][] = [['Account', 'Type', 'Institution', 'Last 4', 'Opening balance', 'Archived'], ...listAccounts(true).map((account): Cell[] => [account.name, account.kind, account.institution, account.last4, account.openingBalance / 100, account.archived ? 'yes' : 'no'])]
  return createXlsx([
    { name: 'Transactions', rows: transactionSheet, widths: [11, 9, 9, 12, 8, 16, 24, 30, 16, 16, 14, 16, 10, 11, 28, 12, 18, 26] },
    { name: 'Summary', rows: summary, widths: [26, 14, 10, 12] },
    { name: 'Budgets', rows: budgets, widths: [22, 18, 10, 12, 16, 12, 10] },
    { name: 'Accounts', rows: accounts, widths: [22, 12, 20, 8, 16, 10] },
  ])
}

function buildPdf(transactions: Transaction[], options: ExportOptions, now: number): string {
  const range = summaryRange(transactions, options)
  const totals = totalsFor(range, options.accountId === undefined ? undefined : [options.accountId])
  const categories = categoryMap()
  const account = options.accountId === undefined ? undefined : listAccounts(true).find((item) => item.id === options.accountId)
  const table: PdfTable = {
    title: 'Daybook statement',
    subtitle: `${longDate(range.start)} - ${longDate(range.end)}${account === undefined ? ' - all accounts' : ` - ${account.name}`}`,
    summary: [
      ['Income', formatMoney(totals.income)],
      ['Spending', formatMoney(totals.expense)],
      ['Net', formatMoney(totals.net, { signed: true })],
      ['Transactions', String(totals.count)],
    ],
    columns: [
      { header: 'Date', width: 64 },
      { header: 'Merchant / note', width: 196 },
      { header: 'Category', width: 105 },
      { header: 'Method', width: 70 },
      { header: 'Amount', width: 80, align: 'right' },
    ],
    rows: transactions.map((item) => [
      isoDate(item.occurredAt),
      item.merchant.length > 0 ? item.merchant : item.note,
      item.type === 'transfer' ? 'Transfer' : (categories.get(item.categoryId ?? '')?.name ?? 'Uncategorised'),
      paymentMethodLabels[item.paymentMethod],
      formatMoney(item.type === 'expense' ? -item.amount : item.amount, { decimals: 'always', signed: item.type === 'income' }),
    ]),
    footer: `Generated by Daybook on ${longDate(now)}. Figures come from records on this device.`,
  }
  return createPdf(table)
}

/** Writes an export file into the shareable exports folder and returns where it is. */
export async function exportData(options: ExportOptions, now = Date.now()): Promise<ExportResult> {
  const info = formatInfo[options.format]
  const fileName = `${options.format === 'json' ? `Daybook-backup-${isoDate(now)}` : fileStem(options, now)}.${info.extension}`
  const path = `${exportsDirectory()}/${fileName}`
  let count: number
  let contents: string | Uint8Array
  if (options.format === 'json') {
    const backup = createBackup(now)
    count = Object.values(backup.counts).reduce((sum, value) => sum + value, 0)
    contents = JSON.stringify(backup)
  } else {
    const transactions = await loadTransactions(options)
    count = transactions.length
    if (options.format === 'csv') contents = toCsv([header, ...transactionRows(transactions).map((row) => row.text)])
    else if (options.format === 'xlsx') contents = buildXlsx(transactions, options)
    else contents = buildPdf(transactions, options, now)
  }
  await writeFile(path, contents)
  return { path, fileName, mimeType: info.mimeType, count, bytes: fileSize(path) }
}

/** The CSV header Daybook writes, so its own exports can be recognised on import. */
export const daybookCsvHeader = header
