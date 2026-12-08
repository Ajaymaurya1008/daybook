import { addDays, addMonths, DAY, endOfDay, endOfMonth, previousRange, startOfDay, startOfMonth, startOfWeek, type DateRange } from '../domain/dates'
import type { Paise } from '../domain/money'
import { accountBalances, listAccounts } from './entities'
import { query, scalar, type SqlParam } from './db'

/**
 * Deterministic financial calculations. Every number shown as "actual" in the app, including the
 * assistant's answers, comes from these SQL aggregates over confirmed transactions.
 */

export interface PeriodTotals {
  income: Paise
  expense: Paise
  net: Paise
  /** Share of income kept, from 0 to 1. Undefined when there was no income. */
  savingsRate: number | undefined
  count: number
}

export function totalsFor(range: DateRange, accountIds?: string[]): PeriodTotals {
  const params: SqlParam[] = [range.start, range.end]
  let accountClause = ''
  if (accountIds !== undefined && accountIds.length > 0) {
    accountClause = `AND account_id IN (${accountIds.map(() => '?').join(',')})`
    params.push(...accountIds)
  }
  const row = query<{ income: number | null; expense: number | null; count: number }>(
    `SELECT SUM(CASE WHEN type = 'income' THEN amount END) AS income,
            SUM(CASE WHEN type = 'expense' THEN amount END) AS expense,
            COUNT(*) AS count
     FROM transactions WHERE status = 'confirmed' AND occurred_at BETWEEN ? AND ? ${accountClause}`,
    params,
  )[0]
  const income = row?.income ?? 0
  const expense = row?.expense ?? 0
  return { income, expense, net: income - expense, savingsRate: income > 0 ? (income - expense) / income : undefined, count: row?.count ?? 0 }
}

export function spentBetween(start: number, end: number): Paise {
  return scalar<number>("SELECT COALESCE(SUM(amount), 0) FROM transactions WHERE type = 'expense' AND status = 'confirmed' AND occurred_at BETWEEN ? AND ?", [start, end]) ?? 0
}

export interface SpendingSnapshot {
  today: Paise
  week: Paise
  month: Paise
  /** Spent by the same day of last month, for a like-for-like comparison. */
  lastMonthToDate: Paise
  lastMonthTotal: Paise
}

export function spendingSnapshot(now = Date.now()): SpendingSnapshot {
  const monthStart = startOfMonth(now)
  const lastMonthStart = addMonths(monthStart, -1)
  const dayOfMonth = new Date(now).getDate()
  const lastMonthSameDay = Math.min(endOfDay(addDays(lastMonthStart, dayOfMonth - 1)), endOfMonth(lastMonthStart))
  return {
    today: spentBetween(startOfDay(now), endOfDay(now)),
    week: spentBetween(startOfWeek(now), endOfDay(now)),
    month: spentBetween(monthStart, endOfDay(now)),
    lastMonthToDate: spentBetween(lastMonthStart, lastMonthSameDay),
    lastMonthTotal: spentBetween(lastMonthStart, endOfMonth(lastMonthStart)),
  }
}

export interface DailyPoint {
  day: number
  amount: Paise
}

/** Spending per calendar day, including zero days, for the line chart. */
export function dailySpending(range: DateRange): DailyPoint[] {
  const rows = query<{ day: number; amount: number }>(
    `SELECT occurred_at AS day, amount FROM transactions WHERE type = 'expense' AND status = 'confirmed' AND occurred_at BETWEEN ? AND ?`,
    [range.start, range.end],
  )
  const totals = new Map<number, number>()
  for (const row of rows) {
    const day = startOfDay(row.day)
    totals.set(day, (totals.get(day) ?? 0) + row.amount)
  }
  const points: DailyPoint[] = []
  const last = startOfDay(Math.min(range.end, Date.now()))
  for (let day = startOfDay(range.start); day <= last; day = addDays(day, 1)) {
    points.push({ day, amount: totals.get(day) ?? 0 })
  }
  return points
}

export interface CategoryTotal {
  categoryId: string
  amount: Paise
  count: number
  share: number
}

export function categoryBreakdown(range: DateRange, type: 'expense' | 'income' = 'expense'): CategoryTotal[] {
  const rows = query<{ category_id: string | null; amount: number; count: number }>(
    `SELECT COALESCE(category_id, 'other_expense') AS category_id, SUM(amount) AS amount, COUNT(DISTINCT transaction_id) AS count
     FROM transaction_lines WHERE type = ? AND status = 'confirmed' AND occurred_at BETWEEN ? AND ?
     GROUP BY COALESCE(category_id, 'other_expense') ORDER BY amount DESC`,
    [type, range.start, range.end],
  )
  const total = rows.reduce((sum, row) => sum + row.amount, 0)
  return rows.map((row) => ({ categoryId: row.category_id ?? 'other_expense', amount: row.amount, count: row.count, share: total > 0 ? row.amount / total : 0 }))
}

export interface MonthlyFlow {
  month: number
  income: Paise
  expense: Paise
}

export function monthlyFlows(months: number, now = Date.now()): MonthlyFlow[] {
  const first = addMonths(startOfMonth(now), -(months - 1))
  const rows = query<{ occurred_at: number; type: string; amount: number }>(
    `SELECT occurred_at, type, amount FROM transactions WHERE status = 'confirmed' AND type IN ('income','expense') AND occurred_at >= ?`,
    [first],
  )
  const flows: MonthlyFlow[] = []
  for (let index = 0; index < months; index++) flows.push({ month: addMonths(first, index), income: 0, expense: 0 })
  for (const row of rows) {
    const date = new Date(row.occurred_at)
    const firstDate = new Date(first)
    const index = (date.getFullYear() - firstDate.getFullYear()) * 12 + date.getMonth() - firstDate.getMonth()
    const flow = flows[index]
    if (flow === undefined) continue
    if (row.type === 'income') flow.income += row.amount
    else flow.expense += row.amount
  }
  return flows
}

/** Spending per weekday (Monday first) for this week and last week. */
export function weeklyComparison(now = Date.now()): { thisWeek: Paise[]; lastWeek: Paise[] } {
  const thisStart = startOfWeek(now)
  const lastStart = addDays(thisStart, -7)
  const rows = query<{ occurred_at: number; amount: number }>(
    `SELECT occurred_at, amount FROM transactions WHERE type = 'expense' AND status = 'confirmed' AND occurred_at BETWEEN ? AND ?`,
    [lastStart, endOfDay(addDays(thisStart, 6))],
  )
  const thisWeek = new Array<number>(7).fill(0)
  const lastWeek = new Array<number>(7).fill(0)
  for (const row of rows) {
    const index = (new Date(row.occurred_at).getDay() + 6) % 7
    if (row.occurred_at >= thisStart) thisWeek[index]! += row.amount
    else lastWeek[index]! += row.amount
  }
  return { thisWeek, lastWeek }
}

export interface RangeMetrics extends PeriodTotals {
  averageDaily: Paise
  averageTransaction: Paise
  largest: { id: string; merchant: string; amount: Paise; occurredAt: number; categoryId: string | null } | undefined
  previous: PeriodTotals
}

export function rangeMetrics(range: DateRange): RangeMetrics {
  const totals = totalsFor(range)
  const expenseStats = query<{ count: number; total: number | null }>(
    "SELECT COUNT(*) AS count, SUM(amount) AS total FROM transactions WHERE type = 'expense' AND status = 'confirmed' AND occurred_at BETWEEN ? AND ?",
    [range.start, range.end],
  )[0]
  const days = Math.max(1, Math.round((Math.min(range.end, endOfDay(Date.now())) - range.start) / DAY))
  const largest = query<{ id: string; merchant: string; amount: number; occurred_at: number; category_id: string | null }>(
    "SELECT id, merchant, amount, occurred_at, category_id FROM transactions WHERE type = 'expense' AND status = 'confirmed' AND occurred_at BETWEEN ? AND ? ORDER BY amount DESC LIMIT 1",
    [range.start, range.end],
  )[0]
  return {
    ...totals,
    averageDaily: Math.round(totals.expense / days),
    averageTransaction: expenseStats !== undefined && expenseStats.count > 0 ? Math.round((expenseStats.total ?? 0) / expenseStats.count) : 0,
    largest: largest === undefined ? undefined : { id: largest.id, merchant: largest.merchant, amount: largest.amount, occurredAt: largest.occurred_at, categoryId: largest.category_id },
    previous: totalsFor(previousRange(range)),
  }
}

/** Cumulative net savings at the end of each month, for the savings growth chart. */
export function savingsGrowth(months: number, now = Date.now()): { month: number; cumulative: Paise; net: Paise }[] {
  const flows = monthlyFlows(months, now)
  let cumulative = 0
  return flows.map((flow) => {
    const net = flow.income - flow.expense
    cumulative += net
    return { month: flow.month, cumulative, net }
  })
}

export interface NetWorth {
  total: Paise
  assets: Paise
  liabilities: Paise
  accounts: { id: string; balance: Paise }[]
}

export function netWorth(): NetWorth {
  const balances = accountBalances()
  const accounts = listAccounts().map((account) => ({ id: account.id, balance: balances.get(account.id) ?? 0 }))
  let assets = 0
  let liabilities = 0
  for (const { balance } of accounts) {
    if (balance >= 0) assets += balance
    else liabilities += -balance
  }
  return { total: assets - liabilities, assets, liabilities, accounts }
}

/** Monthly spend for a single category across recent months, for trend questions and drill-downs. */
export function categoryTrend(categoryId: string, months: number, now = Date.now()): { month: number; amount: Paise }[] {
  const first = addMonths(startOfMonth(now), -(months - 1))
  const result: { month: number; amount: Paise }[] = []
  for (let index = 0; index < months; index++) {
    const start = addMonths(first, index)
    const amount =
      scalar<number>(
        "SELECT COALESCE(SUM(amount), 0) FROM transaction_lines WHERE type = 'expense' AND status = 'confirmed' AND category_id = ? AND occurred_at BETWEEN ? AND ?",
        [categoryId, start, endOfMonth(start)],
      ) ?? 0
    result.push({ month: start, amount })
  }
  return result
}

export function topMerchants(range: DateRange, limit = 5): { merchant: string; merchantKey: string; amount: Paise; count: number }[] {
  return query<{ merchant: string; merchantKey: string; amount: number; count: number }>(
    `SELECT MAX(merchant) AS merchant, merchant_key AS merchantKey, SUM(amount) AS amount, COUNT(*) AS count FROM transactions
     WHERE type = 'expense' AND status = 'confirmed' AND occurred_at BETWEEN ? AND ? AND merchant_key <> ''
     GROUP BY merchant_key ORDER BY amount DESC LIMIT ?`,
    [range.start, range.end, limit],
  )
}
