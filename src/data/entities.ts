import { defaultCategories } from '../domain/categories'
import { merchantKey } from '../domain/categorize'
import { addDays, addMonths, endOfMonth, startOfDay, startOfMonth, startOfWeek } from '../domain/dates'
import type { Paise } from '../domain/money'
import type {
  Account,
  AccountKind,
  Budget,
  BudgetPeriod,
  Cadence,
  Category,
  Goal,
  GoalContribution,
  RecurringPayment,
  RecurringStatus,
} from '../domain/types'
import type { CategoryHue } from '../theme/palette'
import type { IconName } from '../ui/icons'
import { notifyChanged, query, run, scalar, tableVersion, transaction } from './db'
import { newId } from './ids'

// Categories -----------------------------------------------------------------------------------

let categoryCache: Map<string, Category> | undefined

export function ensureDefaultCategories(): void {
  transaction(() => {
    for (const category of defaultCategories) {
      run(
        `INSERT INTO categories (id, name, icon, hue, kind, sort_order, is_system) VALUES (?, ?, ?, ?, ?, ?, 1)
         ON CONFLICT(id) DO NOTHING`,
        [category.id, category.name, category.icon, category.hue, category.kind, category.sortOrder],
      )
    }
  })
  categoryCache = undefined
}

export function listCategories(): Category[] {
  return query<{ id: string; name: string; icon: IconName; hue: CategoryHue; kind: 'expense' | 'income'; sort_order: number; is_system: number }>(
    'SELECT id, name, icon, hue, kind, sort_order, is_system FROM categories ORDER BY sort_order, name',
  ).map((row) => ({ id: row.id, name: row.name, icon: row.icon, hue: row.hue, kind: row.kind, sortOrder: row.sort_order, isSystem: row.is_system === 1 }))
}

/** Cached lookup. Categories change rarely and every transaction row needs one. */
export function categoryMap(): Map<string, Category> {
  if (categoryCache === undefined) categoryCache = new Map(listCategories().map((category) => [category.id, category]))
  return categoryCache
}

export function getCategory(id: string | null): Category | undefined {
  return id === null ? undefined : categoryMap().get(id)
}

export function createCategory(input: { name: string; icon: IconName; hue: CategoryHue; kind: 'expense' | 'income' }): Category {
  const id = newId('c_')
  const order = (scalar<number>('SELECT MAX(sort_order) FROM categories WHERE kind = ?', [input.kind]) ?? 0) + 1
  run('INSERT INTO categories (id, name, icon, hue, kind, sort_order, is_system) VALUES (?, ?, ?, ?, ?, ?, 0)', [id, input.name.trim(), input.icon, input.hue, input.kind, order])
  categoryCache = undefined
  notifyChanged('categories')
  return getCategory(id)!
}

export function updateCategory(id: string, input: { name: string; icon: IconName; hue: CategoryHue }): void {
  run('UPDATE categories SET name = ?, icon = ?, hue = ? WHERE id = ?', [input.name.trim(), input.icon, input.hue, id])
  categoryCache = undefined
  notifyChanged('categories')
}

export function deleteCategory(id: string): void {
  const category = getCategory(id)
  if (category === undefined) return
  if (category.isSystem) throw new Error('Built-in categories cannot be deleted.')
  run('DELETE FROM categories WHERE id = ?', [id])
  categoryCache = undefined
  notifyChanged('categories', 'transactions', 'budgets')
}

// Accounts -------------------------------------------------------------------------------------

interface AccountRow {
  id: string
  name: string
  kind: AccountKind
  institution: string
  last4: string
  opening_balance: number
  hue: CategoryHue
  is_sample: number
  archived: number
  created_at: number
}

function toAccount(row: AccountRow): Account {
  return {
    id: row.id,
    name: row.name,
    kind: row.kind,
    institution: row.institution,
    last4: row.last4,
    openingBalance: row.opening_balance,
    hue: row.hue,
    isSample: row.is_sample === 1,
    archived: row.archived === 1,
    createdAt: row.created_at,
  }
}

export function listAccounts(includeArchived = false): Account[] {
  return query<AccountRow>(
    `SELECT id, name, kind, institution, last4, opening_balance, hue, is_sample, archived, created_at FROM accounts ${includeArchived ? '' : 'WHERE archived = 0'} ORDER BY created_at`,
  ).map(toAccount)
}

let accountCache: { version: number; byId: Map<string, Account> } | undefined

/** Every transaction row shows its account, so lookups come from a map rebuilt whenever accounts change. */
function accountMap(): Map<string, Account> {
  const version = tableVersion('accounts')
  if (accountCache?.version !== version) accountCache = { version, byId: new Map(listAccounts(true).map((account) => [account.id, account])) }
  return accountCache.byId
}

export function getAccount(id: string | null): Account | undefined {
  if (id === null) return undefined
  const cached = accountMap().get(id)
  if (cached !== undefined) return cached
  const row = query<AccountRow>('SELECT id, name, kind, institution, last4, opening_balance, hue, is_sample, archived, created_at FROM accounts WHERE id = ?', [id])[0]
  return row === undefined ? undefined : toAccount(row)
}

export function createAccount(input: { name: string; kind: AccountKind; institution: string; last4: string; openingBalance: Paise; hue: CategoryHue; isSample?: boolean }): Account {
  const id = newId('a_')
  run(
    'INSERT INTO accounts (id, name, kind, institution, last4, opening_balance, hue, is_sample, archived, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)',
    [id, input.name.trim(), input.kind, input.institution.trim(), input.last4.trim(), input.openingBalance, input.hue, input.isSample === true ? 1 : 0, Date.now()],
  )
  notifyChanged('accounts')
  return getAccount(id)!
}

export function updateAccount(id: string, input: { name: string; institution: string; last4: string; openingBalance: Paise; hue: CategoryHue }): void {
  run('UPDATE accounts SET name = ?, institution = ?, last4 = ?, opening_balance = ?, hue = ? WHERE id = ?', [
    input.name.trim(),
    input.institution.trim(),
    input.last4.trim(),
    input.openingBalance,
    input.hue,
    id,
  ])
  notifyChanged('accounts')
}

export function archiveAccount(id: string, archived: boolean): void {
  run('UPDATE accounts SET archived = ? WHERE id = ?', [archived ? 1 : 0, id])
  notifyChanged('accounts')
}

/**
 * Current balance per account: opening balance, plus income, minus expenses, with transfers
 * moving money between the two accounts. Credit cards report the amount owed as a negative balance.
 */
export function accountBalances(): Map<string, Paise> {
  const rows = query<{ id: string; balance: number }>(
    `SELECT a.id,
       a.opening_balance
       + COALESCE((SELECT SUM(CASE type WHEN 'income' THEN amount WHEN 'expense' THEN -amount WHEN 'transfer' THEN -amount END)
                   FROM transactions WHERE account_id = a.id AND status = 'confirmed'), 0)
       + COALESCE((SELECT SUM(amount) FROM transactions WHERE to_account_id = a.id AND type = 'transfer' AND status = 'confirmed'), 0)
       AS balance
     FROM accounts a`,
  )
  return new Map(rows.map((row) => [row.id, row.balance]))
}

// Budgets --------------------------------------------------------------------------------------

interface BudgetRow {
  id: string
  name: string
  category_id: string | null
  amount: number
  period: BudgetPeriod
  start_date: number | null
  end_date: number | null
  alert_at: number
  is_sample: number
  created_at: number
}

function toBudget(row: BudgetRow): Budget {
  return {
    id: row.id,
    name: row.name,
    categoryId: row.category_id,
    amount: row.amount,
    period: row.period,
    startDate: row.start_date,
    endDate: row.end_date,
    alertAt: row.alert_at,
    isSample: row.is_sample === 1,
    createdAt: row.created_at,
  }
}

export function listBudgets(): Budget[] {
  return query<BudgetRow>(
    'SELECT id, name, category_id, amount, period, start_date, end_date, alert_at, is_sample, created_at FROM budgets ORDER BY category_id IS NOT NULL, created_at',
  ).map(toBudget)
}

export function getBudget(id: string): Budget | undefined {
  const row = query<BudgetRow>('SELECT id, name, category_id, amount, period, start_date, end_date, alert_at, is_sample, created_at FROM budgets WHERE id = ?', [id])[0]
  return row === undefined ? undefined : toBudget(row)
}

export function saveBudget(input: Omit<Budget, 'id' | 'createdAt' | 'isSample'> & { id?: string; isSample?: boolean }): Budget {
  if (input.amount <= 0) throw new Error('Enter a budget amount greater than zero.')
  if (input.period === 'custom' && (input.startDate === null || input.endDate === null || input.endDate < input.startDate)) {
    throw new Error('Choose a start and end date for a custom budget.')
  }
  const id = input.id ?? newId('b_')
  run(
    `INSERT INTO budgets (id, name, category_id, amount, period, start_date, end_date, alert_at, is_sample, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET name = excluded.name, category_id = excluded.category_id, amount = excluded.amount,
       period = excluded.period, start_date = excluded.start_date, end_date = excluded.end_date, alert_at = excluded.alert_at`,
    [id, input.name.trim(), input.categoryId, input.amount, input.period, input.startDate, input.endDate, input.alertAt, input.isSample === true ? 1 : 0, Date.now()],
  )
  notifyChanged('budgets')
  return getBudget(id)!
}

export function deleteBudget(id: string): void {
  run('DELETE FROM budgets WHERE id = ?', [id])
  notifyChanged('budgets')
}

/** The window a budget currently measures. */
export function budgetWindow(budget: Budget, now = Date.now()): { start: number; end: number } {
  if (budget.period === 'weekly') {
    const start = startOfWeek(now)
    return { start, end: addDays(start, 7) - 1 }
  }
  if (budget.period === 'custom' && budget.startDate !== null && budget.endDate !== null) {
    return { start: budget.startDate, end: budget.endDate }
  }
  return { start: startOfMonth(now), end: endOfMonth(now) }
}

export function budgetSpent(budget: Budget, window = budgetWindow(budget)): Paise {
  const categoryClause = budget.categoryId === null ? '' : 'AND category_id = ?'
  const params = budget.categoryId === null ? [window.start, window.end] : [window.start, window.end, budget.categoryId]
  return (
    scalar<number>(
      `SELECT COALESCE(SUM(amount), 0) FROM transaction_lines WHERE type = 'expense' AND status = 'confirmed' AND occurred_at BETWEEN ? AND ? ${categoryClause}`,
      params,
    ) ?? 0
  )
}

export interface BudgetProgress {
  budget: Budget
  spent: Paise
  remaining: Paise
  ratio: number
  window: { start: number; end: number }
  /** Spending projected to the end of the window at the current daily pace. */
  projected: Paise
}

/** Categories paid once a period. Their spending is not extrapolated day by day. */
const FIXED_CATEGORIES = ['rent', 'emi', 'investments', 'insurance']

/**
 * Typical day-to-day spending over the last 28 days, for projections. Fixed categories and
 * merchants with an active recurring schedule are left out, so paying rent on the 3rd does not
 * make the month look like it will cost thirty rents.
 */
export function variableDailyRate(categoryId: string | null, now = Date.now()): Paise {
  const params: (string | number)[] = [now - 28 * 24 * 3600 * 1000, now, ...FIXED_CATEGORIES]
  let categoryClause = ''
  if (categoryId !== null) {
    categoryClause = 'AND category_id = ?'
    params.push(categoryId)
  }
  const total =
    scalar<number>(
      `SELECT COALESCE(SUM(amount), 0) FROM transaction_lines
       WHERE type = 'expense' AND status = 'confirmed' AND occurred_at BETWEEN ? AND ?
         AND COALESCE(category_id, '') NOT IN (${FIXED_CATEGORIES.map(() => '?').join(',')})
         AND merchant_key NOT IN (SELECT merchant_key FROM recurring_payments WHERE status = 'active' AND merchant_key <> '')
         ${categoryClause}`,
      params,
    ) ?? 0
  return total / 28
}

export function budgetProgress(now = Date.now()): BudgetProgress[] {
  return listBudgets().map((budget) => {
    const window = budgetWindow(budget, now)
    const spent = budgetSpent(budget, window)
    const remainingDays = Math.max(0, (window.end - Math.max(now, window.start)) / (24 * 3600 * 1000))
    const projected = now >= window.end ? spent : Math.round(spent + variableDailyRate(budget.categoryId, now) * remainingDays)
    return { budget, spent, remaining: budget.amount - spent, ratio: spent / budget.amount, window, projected }
  })
}

/** Month-by-month history of one budget: what was spent against the same limit. */
/** Period-by-period history of a monthly or weekly budget: what was spent against the same limit. */
export function budgetHistory(budget: Budget, periods = 6, now = Date.now()): { start: number; spent: Paise; limit: Paise }[] {
  const history: { start: number; spent: Paise; limit: Paise }[] = []
  for (let index = periods - 1; index >= 0; index--) {
    const start = budget.period === 'weekly' ? addDays(startOfWeek(now), -7 * index) : addMonths(startOfMonth(now), -index)
    const window = { start, end: budget.period === 'weekly' ? addDays(start, 7) - 1 : endOfMonth(start) }
    history.push({ start, spent: budgetSpent(budget, window), limit: budget.amount })
  }
  return history
}

// Goals ----------------------------------------------------------------------------------------

interface GoalRow {
  id: string
  name: string
  icon: IconName
  hue: CategoryHue
  target_amount: number
  target_date: number | null
  is_sample: number
  created_at: number
  saved: number
}

export interface GoalProgress {
  goal: Goal
  saved: Paise
  ratio: number
  /** Estimated completion date from the average monthly contribution so far, if any. */
  estimatedCompletion: number | null
  /** Monthly amount needed to hit the target date, if one is set and not yet reached. */
  monthlyNeeded: Paise | null
}

export function listGoals(now = Date.now()): GoalProgress[] {
  const rows = query<GoalRow>(
    `SELECT g.id, g.name, g.icon, g.hue, g.target_amount, g.target_date, g.is_sample, g.created_at,
            COALESCE((SELECT SUM(amount) FROM goal_contributions WHERE goal_id = g.id), 0) AS saved
     FROM goals g ORDER BY g.created_at`,
  )
  return rows.map((row) => {
    const goal: Goal = {
      id: row.id,
      name: row.name,
      icon: row.icon,
      hue: row.hue,
      targetAmount: row.target_amount,
      targetDate: row.target_date,
      isSample: row.is_sample === 1,
      createdAt: row.created_at,
    }
    const remaining = Math.max(0, goal.targetAmount - row.saved)
    const first = scalar<number>('SELECT MIN(occurred_at) FROM goal_contributions WHERE goal_id = ?', [goal.id])
    let estimatedCompletion: number | null = null
    if (remaining === 0) {
      estimatedCompletion = scalar<number>('SELECT MAX(occurred_at) FROM goal_contributions WHERE goal_id = ?', [goal.id]) ?? now
    } else if (first !== undefined && row.saved > 0) {
      const months = Math.max(1, (now - first) / (30.44 * 24 * 3600 * 1000))
      const monthly = row.saved / months
      estimatedCompletion = monthly > 0 ? now + (remaining / monthly) * 30.44 * 24 * 3600 * 1000 : null
    }
    let monthlyNeeded: Paise | null = null
    if (goal.targetDate !== null && remaining > 0 && goal.targetDate > now) {
      const months = Math.max(1, (goal.targetDate - now) / (30.44 * 24 * 3600 * 1000))
      monthlyNeeded = Math.ceil(remaining / months)
    }
    return { goal, saved: row.saved, ratio: row.saved / goal.targetAmount, estimatedCompletion, monthlyNeeded }
  })
}

export function saveGoal(input: { id?: string; name: string; icon: IconName; hue: CategoryHue; targetAmount: Paise; targetDate: number | null; isSample?: boolean }): string {
  if (input.targetAmount <= 0) throw new Error('Enter a target greater than zero.')
  const id = input.id ?? newId('g_')
  run(
    `INSERT INTO goals (id, name, icon, hue, target_amount, target_date, is_sample, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET name = excluded.name, icon = excluded.icon, hue = excluded.hue, target_amount = excluded.target_amount, target_date = excluded.target_date`,
    [id, input.name.trim(), input.icon, input.hue, input.targetAmount, input.targetDate, input.isSample === true ? 1 : 0, Date.now()],
  )
  notifyChanged('goals')
  return id
}

export function deleteGoal(id: string): void {
  run('DELETE FROM goals WHERE id = ?', [id])
  notifyChanged('goals')
}

export function addContribution(goalId: string, amount: Paise, occurredAt = Date.now(), note = ''): void {
  if (amount === 0) throw new Error('Enter an amount.')
  run('INSERT INTO goal_contributions (id, goal_id, amount, occurred_at, note) VALUES (?, ?, ?, ?, ?)', [newId('gc_'), goalId, amount, occurredAt, note])
  notifyChanged('goals')
}

export function listContributions(goalId: string): GoalContribution[] {
  return query<{ id: string; goal_id: string; amount: number; occurred_at: number; note: string }>(
    'SELECT id, goal_id, amount, occurred_at, note FROM goal_contributions WHERE goal_id = ? ORDER BY occurred_at DESC',
    [goalId],
  ).map((row) => ({ id: row.id, goalId: row.goal_id, amount: row.amount, occurredAt: row.occurred_at, note: row.note }))
}

// Recurring payments ---------------------------------------------------------------------------

interface RecurringRow {
  id: string
  name: string
  merchant: string
  amount: number
  category_id: string | null
  account_id: string | null
  cadence: Cadence
  next_due: number
  is_subscription: number
  status: RecurringStatus
  remind_days_before: number
  is_sample: number
  created_at: number
}

function toRecurring(row: RecurringRow): RecurringPayment {
  return {
    id: row.id,
    name: row.name,
    merchant: row.merchant,
    amount: row.amount,
    categoryId: row.category_id,
    accountId: row.account_id,
    cadence: row.cadence,
    nextDue: row.next_due,
    isSubscription: row.is_subscription === 1,
    status: row.status,
    remindDaysBefore: row.remind_days_before,
    isSample: row.is_sample === 1,
    createdAt: row.created_at,
  }
}

const recurringColumns = 'id, name, merchant, amount, category_id, account_id, cadence, next_due, is_subscription, status, remind_days_before, is_sample, created_at'

export function listRecurring(statuses: RecurringStatus[] = ['active', 'paused']): RecurringPayment[] {
  const marks = statuses.map(() => '?').join(',')
  return query<RecurringRow>(`SELECT ${recurringColumns} FROM recurring_payments WHERE status IN (${marks}) ORDER BY next_due`, statuses).map(toRecurring)
}

export function nextDueAfter(due: number, cadence: Cadence): number {
  switch (cadence) {
    case 'weekly':
      return addDays(due, 7)
    case 'monthly':
      return addMonths(due, 1)
    case 'quarterly':
      return addMonths(due, 3)
    case 'yearly':
      return addMonths(due, 12)
  }
}

function previousDueBefore(due: number, cadence: Cadence): number {
  switch (cadence) {
    case 'weekly':
      return addDays(due, -7)
    case 'monthly':
      return addMonths(due, -1)
    case 'quarterly':
      return addMonths(due, -3)
    case 'yearly':
      return addMonths(due, -12)
  }
}

/**
 * The window in which a payment counts toward the instalment due on `due`: from a few days before it
 * (bills are often paid early) until shortly before the following instalment.
 */
export function recurringCycleWindow(due: number, cadence: Cadence): { start: number; end: number } {
  const lead = cadence === 'weekly' ? 2 : 10
  return {
    start: Math.max(addDays(startOfDay(previousDueBefore(due, cadence)), 1), addDays(startOfDay(due), -lead)),
    end: addDays(startOfDay(nextDueAfter(due, cadence)), -lead) - 1,
  }
}

/** A confirmed payment to this merchant that already covers the instalment due on `due`, if there is one. */
export function paymentForCycle(item: Pick<RecurringPayment, 'merchant' | 'name' | 'cadence' | 'nextDue'>, due = item.nextDue): { id: string; occurredAt: number; amount: Paise } | undefined {
  const key = merchantKey(item.merchant || item.name)
  if (key.length === 0) return undefined
  const window = recurringCycleWindow(due, item.cadence)
  const row = query<{ id: string; occurred_at: number; amount: number }>(
    `SELECT id, occurred_at, amount FROM transactions WHERE merchant_key = ? AND type = 'expense' AND status = 'confirmed' AND occurred_at BETWEEN ? AND ? ORDER BY occurred_at DESC LIMIT 1`,
    [key, window.start, window.end],
  )[0]
  return row === undefined ? undefined : { id: row.id, occurredAt: row.occurred_at, amount: row.amount }
}

/**
 * Moves each active item to its next unpaid instalment. An instalment is settled when a matching payment
 * is found in its window. Subscriptions renew on their own, so they roll on once the day has passed.
 * A missed bill stays overdue until it is paid, or until its next instalment is also past.
 */
export function advanceRecurringDates(now = Date.now()): void {
  const items = query<RecurringRow>(`SELECT ${recurringColumns} FROM recurring_payments WHERE status = 'active'`).map(toRecurring)
  const grace = now - 24 * 3600 * 1000
  const updates: { id: string; due: number }[] = []
  for (const item of items) {
    let due = item.nextDue
    for (let guard = 0; guard < 120; guard++) {
      const settled = paymentForCycle(item, due) !== undefined
      const lapsed = due < grace && (item.isSubscription || nextDueAfter(due, item.cadence) < grace)
      if (!settled && !lapsed) break
      due = nextDueAfter(due, item.cadence)
    }
    if (due !== item.nextDue) updates.push({ id: item.id, due })
  }
  if (updates.length === 0) return
  transaction(() => {
    for (const update of updates) run('UPDATE recurring_payments SET next_due = ? WHERE id = ?', [update.due, update.id])
  })
  notifyChanged('recurring')
}

export function setRecurringNextDue(id: string, due: number): void {
  run('UPDATE recurring_payments SET next_due = ? WHERE id = ?', [due, id])
  notifyChanged('recurring')
}

export function saveRecurring(input: Omit<RecurringPayment, 'id' | 'createdAt' | 'isSample'> & { id?: string; isSample?: boolean }): string {
  if (input.amount <= 0) throw new Error('Enter an amount greater than zero.')
  const id = input.id ?? newId('r_')
  run(
    `INSERT INTO recurring_payments (${recurringColumns.replace(', is_sample, created_at', '')}, merchant_key, is_sample, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET name = excluded.name, merchant = excluded.merchant, merchant_key = excluded.merchant_key, amount = excluded.amount,
       category_id = excluded.category_id, account_id = excluded.account_id, cadence = excluded.cadence, next_due = excluded.next_due,
       is_subscription = excluded.is_subscription, status = excluded.status, remind_days_before = excluded.remind_days_before`,
    [
      id,
      input.name.trim(),
      input.merchant.trim(),
      input.amount,
      input.categoryId,
      input.accountId,
      input.cadence,
      input.nextDue,
      input.isSubscription ? 1 : 0,
      input.status,
      input.remindDaysBefore,
      merchantKey(input.merchant || input.name),
      input.isSample === true ? 1 : 0,
      Date.now(),
    ],
  )
  notifyChanged('recurring')
  return id
}

export function setRecurringStatus(id: string, status: RecurringStatus): void {
  run('UPDATE recurring_payments SET status = ? WHERE id = ?', [status, id])
  notifyChanged('recurring')
}

export function deleteRecurring(id: string): void {
  run('DELETE FROM recurring_payments WHERE id = ?', [id])
  notifyChanged('recurring')
}

/** Past payments that match a recurring item, newest first, for its history view. */
export function recurringHistory(item: RecurringPayment, limit = 12): { occurredAt: number; amount: Paise; id: string }[] {
  const key = merchantKey(item.merchant || item.name)
  return query<{ id: string; occurred_at: number; amount: number }>(
    `SELECT id, occurred_at, amount FROM transactions WHERE merchant_key = ? AND type = 'expense' AND status = 'confirmed' ORDER BY occurred_at DESC LIMIT ?`,
    [key, limit],
  ).map((row) => ({ id: row.id, occurredAt: row.occurred_at, amount: row.amount }))
}

export function getRecurring(id: string): RecurringPayment | undefined {
  const row = query<RecurringRow>(`SELECT ${recurringColumns} FROM recurring_payments WHERE id = ?`, [id])[0]
  return row === undefined ? undefined : toRecurring(row)
}

export function getGoalProgress(id: string): GoalProgress | undefined {
  return listGoals().find((item) => item.goal.id === id)
}

export function deleteContribution(id: string): void {
  run('DELETE FROM goal_contributions WHERE id = ?', [id])
  notifyChanged('goals')
}

/** Drops the in-memory category lookup after bulk changes such as a restore. */
export function invalidateCategoryCache(): void {
  categoryCache = undefined
}
