import { categoryBreakdown, monthlyFlows, netWorth, totalsFor } from './analytics'
import { databasePath } from './db'
import { accountBalances } from './entities'
import { exportData } from './exporters'
import { planDaybookImport } from './importers'
import { countTransactions, findTransactionsSync } from './transactions'
import { DAY, startOfMonth } from '../domain/dates'
import { parseCsv } from '../lib/csv'
import { fileExists, fileSize, readTextFile, removeFile } from '../platform/files'

export interface BenchmarkResult {
  name: string
  detail: string
  /** Median of the runs, in milliseconds. */
  medianMs: number
  runs: number
}

const yieldToUi = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2
}

async function measure(name: string, detail: string, work: () => unknown, runs = 7): Promise<BenchmarkResult> {
  work() // Warm-up: the first run pays for statement preparation and page cache.
  const times: number[] = []
  for (let index = 0; index < runs; index++) {
    const started = performance.now()
    work()
    times.push(performance.now() - started)
    await yieldToUi()
  }
  return { name, detail, medianMs: median(times), runs }
}

/** Times the queries behind the main screens against whatever data is on the device right now. */
export async function runQueryBenchmarks(onResult: (result: BenchmarkResult) => void, now = Date.now()): Promise<void> {
  const month = { start: startOfMonth(now), end: now }
  const year = { start: now - 365 * DAY, end: now }
  const food = findTransactionsSync({ limit: 1, search: 'swiggy' }).length > 0 ? 'swiggy' : 'a'
  const cases: [string, string, () => unknown][] = [
    ['Activity list', 'Newest 50 transactions', () => findTransactionsSync({ limit: 50 })],
    ['Search', `Full-text search for “${food}”, first 50`, () => findTransactionsSync({ search: food, limit: 50 })],
    ['Filtered list', 'Expenses in the last 90 days over ₹500', () => findTransactionsSync({ types: ['expense'], from: now - 90 * DAY, minAmount: 50000, limit: 200 })],
    ['Month totals', 'Income, spending and count this month', () => totalsFor(month)],
    ['Category breakdown', 'Spending by category over a year', () => categoryBreakdown(year)],
    ['Cash flow chart', '12 months of income and spending', () => monthlyFlows(12, now)],
    ['Balances', 'Every account balance and net worth', () => (accountBalances(), netWorth())],
    ['Count', 'All transactions', () => countTransactions()],
  ]
  for (const [name, detail, work] of cases) {
    onResult(await measure(name, detail, work))
  }
}

export interface FileBenchmark {
  exportMs: number
  exportBytes: number
  rows: number
  parseMs: number
}

/** Exports every transaction to CSV, then reads it back and plans an import without saving it. */
export async function runCsvBenchmark(fallbackAccountId: string): Promise<FileBenchmark> {
  const exportStarted = performance.now()
  const exported = await exportData({ format: 'csv' })
  const exportMs = performance.now() - exportStarted
  try {
    const parseStarted = performance.now()
    const text = await readTextFile(exported.path)
    const rows = parseCsv(text)
    const plan = planDaybookImport(rows, fallbackAccountId)
    const parseMs = performance.now() - parseStarted
    return { exportMs, exportBytes: exported.bytes, rows: plan.candidates.length, parseMs }
  } finally {
    removeFile(exported.path)
  }
}

/** Size of the database file plus its write-ahead log. */
export function databaseBytes(): number {
  const path = databasePath()
  return [path, `${path}-wal`].reduce((total, file) => total + (fileExists(file) ? fileSize(file) : 0), 0)
}
