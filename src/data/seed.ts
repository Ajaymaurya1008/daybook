import { addDays, addMonths, startOfDay, startOfMonth } from '../domain/dates'
import { toPaise } from '../domain/money'
import type { PaymentMethod, TransactionSource, TransactionStatus, TransactionType } from '../domain/types'
import { notifyChanged, run, scalar, transaction } from './db'
import { addContribution, createAccount, saveBudget, saveGoal, saveRecurring } from './entities'
import { newId } from './ids'
import { insertTransactionsBatch, type TransactionDraft } from './transactions'

/** Deterministic PRNG so the sample data is identical on every install and in screenshots. */
function mulberry32(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let value = state
    value = Math.imul(value ^ (value >>> 15), value | 1)
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61)
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296
  }
}

interface SpendPattern {
  merchants: string[]
  categoryId: string
  perMonth: [number, number]
  amount: [number, number]
  methods: PaymentMethod[]
  hours: [number, number]
  notes?: string[]
}

const patterns: SpendPattern[] = [
  { merchants: ['Swiggy', 'Zomato', 'Swiggy', 'Zomato', 'EatSure'], categoryId: 'food', perMonth: [8, 13], amount: [180, 920], methods: ['upi', 'credit_card'], hours: [12, 23], notes: ['Lunch', 'Dinner', '', '', 'Late night order'] },
  { merchants: ['Third Wave Coffee', 'Starbucks', 'Blue Tokai', 'Chaayos'], categoryId: 'food', perMonth: [3, 6], amount: [220, 640], methods: ['upi', 'credit_card'], hours: [9, 18] },
  { merchants: ['Truffles', 'Meghana Foods', 'Social', 'Toit'], categoryId: 'food', perMonth: [1, 3], amount: [900, 3400], methods: ['credit_card', 'upi'], hours: [19, 23], notes: ['Dinner with friends', 'Team dinner', ''] },
  { merchants: ['Blinkit', 'Zepto', 'BigBasket', 'Swiggy Instamart', 'DMart'], categoryId: 'groceries', perMonth: [6, 10], amount: [240, 2600], methods: ['upi'], hours: [8, 22] },
  { merchants: ['Uber', 'Ola', 'Rapido', 'Namma Yatri', 'Uber'], categoryId: 'transport', perMonth: [8, 14], amount: [60, 640], methods: ['upi', 'wallet'], hours: [8, 23] },
  { merchants: ['Namma Metro'], categoryId: 'transport', perMonth: [2, 4], amount: [200, 500], methods: ['upi'], hours: [8, 10], notes: ['Metro card recharge'] },
  { merchants: ['Indian Oil', 'HPCL', 'Shell'], categoryId: 'fuel', perMonth: [1, 3], amount: [1200, 3100], methods: ['credit_card'], hours: [8, 21] },
  { merchants: ['Amazon', 'Myntra', 'Flipkart', 'Ajio', 'Decathlon', 'Croma'], categoryId: 'shopping', perMonth: [2, 4], amount: [399, 5800], methods: ['credit_card', 'upi'], hours: [10, 23] },
  { merchants: ['BookMyShow', 'PVR Cinemas', 'District'], categoryId: 'entertainment', perMonth: [0, 2], amount: [450, 1400], methods: ['credit_card', 'upi'], hours: [17, 22] },
  { merchants: ['Apollo Pharmacy', 'Tata 1mg', 'PharmEasy'], categoryId: 'health', perMonth: [0, 2], amount: [240, 1600], methods: ['upi'], hours: [9, 21] },
  { merchants: ['Urban Company'], categoryId: 'home', perMonth: [0, 1], amount: [499, 1899], methods: ['upi'], hours: [10, 18], notes: ['Deep cleaning', 'AC service', 'Plumber'] },
  { merchants: ['Kirana Store', 'Chai Point', 'Fruit vendor', 'Auto'], categoryId: 'food', perMonth: [4, 8], amount: [30, 220], methods: ['cash'], hours: [7, 21] },
  { merchants: ['Nykaa', 'Looks Salon'], categoryId: 'personal_care', perMonth: [0, 1], amount: [350, 1800], methods: ['upi'], hours: [11, 20] },
]

interface FixedItem {
  merchant: string
  categoryId: string
  amount: number
  day: number
  method: PaymentMethod
  account: 'bank' | 'card'
  type?: TransactionType
  vary?: number
  note?: string
}

const monthlyFixed: FixedItem[] = [
  { merchant: 'Acme Technologies', categoryId: 'salary', amount: 145000, day: 1, method: 'bank_transfer', account: 'bank', type: 'income', note: 'Salary credit' },
  { merchant: 'Rent – Mr. Sharma', categoryId: 'rent', amount: 28000, day: 3, method: 'upi', account: 'bank', note: 'House rent' },
  { merchant: 'Groww SIP', categoryId: 'investments', amount: 10000, day: 5, method: 'bank_transfer', account: 'bank', note: 'Nifty 50 index fund' },
  { merchant: 'BESCOM', categoryId: 'bills', amount: 2100, day: 10, method: 'upi', account: 'bank', vary: 0.25, note: 'Electricity bill' },
  { merchant: 'Airtel Postpaid', categoryId: 'bills', amount: 699, day: 12, method: 'credit_card', account: 'card' },
  { merchant: 'ACT Fibernet', categoryId: 'bills', amount: 1179, day: 8, method: 'upi', account: 'bank' },
  { merchant: 'Netflix', categoryId: 'subscriptions', amount: 649, day: 15, method: 'credit_card', account: 'card' },
  { merchant: 'Spotify', categoryId: 'subscriptions', amount: 119, day: 18, method: 'credit_card', account: 'card' },
  { merchant: 'YouTube Premium', categoryId: 'subscriptions', amount: 149, day: 21, method: 'credit_card', account: 'card' },
  { merchant: 'iCloud+', categoryId: 'subscriptions', amount: 75, day: 24, method: 'credit_card', account: 'card' },
  { merchant: 'Swiggy One', categoryId: 'subscriptions', amount: 99, day: 26, method: 'upi', account: 'bank' },
]

function between(random: () => number, [min, max]: [number, number]): number {
  return min + random() * (max - min)
}

function pick<T>(random: () => number, items: readonly T[]): T {
  return items[Math.floor(random() * items.length)]!
}

function roundAmount(random: () => number, rupees: number): number {
  // Real payments cluster around round numbers or end in 9.
  const roll = random()
  if (roll < 0.35) return Math.round(rupees / 10) * 10
  if (roll < 0.55) return Math.round(rupees / 10) * 10 - 1
  return Math.round(rupees)
}

export function hasSampleData(): boolean {
  return (scalar<number>('SELECT COUNT(*) FROM accounts WHERE is_sample = 1') ?? 0) > 0
}

export function hasAnyData(): boolean {
  return (scalar<number>('SELECT COUNT(*) FROM accounts') ?? 0) > 0
}

/** Seeds about six months of realistic activity for a salaried professional in Bengaluru. */
export async function seedSampleData(now = Date.now()): Promise<number> {
  const random = mulberry32(20261208)
  const accounts = transaction(() => ({
    bank: createAccount({ name: 'HDFC Savings', kind: 'bank', institution: 'HDFC Bank', last4: '4821', openingBalance: toPaise(86500), hue: 'sky', isSample: true }),
    card: createAccount({ name: 'ICICI Coral', kind: 'credit_card', institution: 'ICICI Bank', last4: '7740', openingBalance: 0, hue: 'coral', isSample: true }),
    wallet: createAccount({ name: 'Paytm Wallet', kind: 'wallet', institution: 'Paytm', last4: '', openingBalance: toPaise(1200), hue: 'teal', isSample: true }),
    cash: createAccount({ name: 'Cash', kind: 'cash', institution: '', last4: '', openingBalance: toPaise(3500), hue: 'lime', isSample: true }),
  }))
  const accountFor = (method: PaymentMethod) =>
    method === 'credit_card' ? accounts.card.id : method === 'wallet' ? accounts.wallet.id : method === 'cash' ? accounts.cash.id : accounts.bank.id

  const drafts: TransactionDraft[] = []
  const add = (draft: {
    type: TransactionType
    amount: number
    categoryId: string | null
    accountId: string
    toAccountId?: string | null
    occurredAt: number
    merchant: string
    note?: string
    method: PaymentMethod
    source?: TransactionSource
    status?: TransactionStatus
    tags?: string[]
    reimbursable?: boolean
    externalRef?: string | null
  }) => {
    if (draft.occurredAt > now) return
    drafts.push({
      id: newId('t_'),
      type: draft.type,
      amount: toPaise(draft.amount),
      categoryId: draft.categoryId,
      accountId: draft.accountId,
      toAccountId: draft.toAccountId ?? null,
      occurredAt: draft.occurredAt,
      merchant: draft.merchant,
      note: draft.note ?? '',
      tags: draft.tags ?? [],
      paymentMethod: draft.method,
      source: draft.source ?? 'sample',
      status: draft.status ?? 'confirmed',
      reimbursable: draft.reimbursable ?? false,
      receiptPath: null,
      externalRef: draft.externalRef ?? null,
      isSample: true,
    })
  }
  const at = (day: number, hourRange: [number, number]) => day + Math.floor(between(random, hourRange) * 60) * 60 * 1000 + Math.floor(random() * 59) * 1000

  const months = 6
  for (let offset = months - 1; offset >= 0; offset--) {
    const monthStart = addMonths(startOfMonth(now), -offset)
    const daysInMonth = new Date(new Date(monthStart).getFullYear(), new Date(monthStart).getMonth() + 1, 0).getDate()

    for (const item of monthlyFixed) {
      const amount = item.vary !== undefined ? roundAmount(random, item.amount * (1 + (random() - 0.5) * 2 * item.vary)) : item.amount
      const day = addDays(monthStart, Math.min(item.day, daysInMonth) - 1)
      add({
        type: item.type ?? 'expense',
        amount,
        categoryId: item.categoryId,
        accountId: item.account === 'card' ? accounts.card.id : accounts.bank.id,
        occurredAt: at(day, item.type === 'income' ? [9, 11] : [8, 21]),
        merchant: item.merchant,
        note: item.note,
        method: item.method,
        externalRef: item.method === 'upi' ? `UPI${Math.floor(random() * 9e11 + 1e11)}` : null,
      })
    }

    for (const pattern of patterns) {
      const count = Math.round(between(random, pattern.perMonth))
      for (let index = 0; index < count; index++) {
        const day = addDays(monthStart, Math.floor(random() * daysInMonth))
        const method = pick(random, pattern.methods)
        add({
          type: 'expense',
          amount: roundAmount(random, between(random, pattern.amount)),
          categoryId: pattern.categoryId,
          accountId: accountFor(method),
          occurredAt: at(day, pattern.hours),
          merchant: pick(random, pattern.merchants),
          note: pattern.notes === undefined ? '' : pick(random, pattern.notes),
          method,
          externalRef: method === 'upi' ? `UPI${Math.floor(random() * 9e11 + 1e11)}` : null,
        })
      }
    }

    // Pay the previous month's card bill from the bank account.
    add({
      type: 'transfer',
      amount: roundAmount(random, between(random, [9000, 16000])),
      categoryId: null,
      accountId: accounts.bank.id,
      toAccountId: accounts.card.id,
      occurredAt: at(addDays(monthStart, 17), [10, 12]),
      merchant: 'ICICI Credit Card bill',
      note: 'Card bill payment',
      method: 'bank_transfer',
    })
    // Wallet and cash top-ups.
    add({ type: 'transfer', amount: 2500, categoryId: null, accountId: accounts.bank.id, toAccountId: accounts.wallet.id, occurredAt: at(addDays(monthStart, 6), [9, 20]), merchant: 'Paytm wallet top-up', method: 'upi' })
    add({ type: 'transfer', amount: 3000, categoryId: null, accountId: accounts.bank.id, toAccountId: accounts.cash.id, occurredAt: at(addDays(monthStart, 2), [9, 20]), merchant: 'ATM withdrawal', note: 'HDFC ATM, Indiranagar', method: 'debit_card' })

    if (offset % 2 === 1) {
      add({ type: 'income', amount: 25000 + Math.round(random() * 10) * 1000, categoryId: 'freelance', accountId: accounts.bank.id, occurredAt: at(addDays(monthStart, 19), [11, 17]), merchant: 'Northwind Studio', note: 'Design consulting invoice', method: 'bank_transfer', tags: ['freelance'] })
    }
    if (offset % 3 === 0) {
      add({ type: 'income', amount: roundAmount(random, between(random, [900, 1500])), categoryId: 'interest', accountId: accounts.bank.id, occurredAt: at(addDays(monthStart, 27), [6, 8]), merchant: 'HDFC Bank', note: 'Savings interest', method: 'bank_transfer' })
      add({ type: 'expense', amount: 4500, categoryId: 'fitness', accountId: accounts.card.id, occurredAt: at(addDays(monthStart, 4), [7, 9]), merchant: 'Cult.fit', note: 'Quarterly membership', method: 'credit_card' })
    }
  }

  // One-off life events.
  const tripStart = addDays(addMonths(startOfMonth(now), -2), 13)
  add({ type: 'expense', amount: 6840, categoryId: 'travel', accountId: accounts.card.id, occurredAt: at(addDays(tripStart, -12), [21, 23]), merchant: 'IndiGo', note: 'BLR → GOI return', method: 'credit_card', tags: ['goa-trip'] })
  add({ type: 'expense', amount: 9200, categoryId: 'travel', accountId: accounts.card.id, occurredAt: at(addDays(tripStart, -10), [21, 23]), merchant: 'MakeMyTrip', note: 'Hotel, 3 nights', method: 'credit_card', tags: ['goa-trip'] })
  add({ type: 'expense', amount: 2350, categoryId: 'food', accountId: accounts.card.id, occurredAt: at(addDays(tripStart, 1), [20, 22]), merchant: 'Thalassa', note: 'Dinner by the sea', method: 'credit_card', tags: ['goa-trip'] })
  add({ type: 'expense', amount: 1800, categoryId: 'transport', accountId: accounts.bank.id, occurredAt: at(addDays(tripStart, 1), [10, 11]), merchant: 'Scooter rental', method: 'upi', tags: ['goa-trip'] })
  add({ type: 'expense', amount: 12999, categoryId: 'shopping', accountId: accounts.card.id, occurredAt: at(addDays(startOfMonth(now), -40), [20, 22]), merchant: 'Croma', note: 'Noise-cancelling headphones', method: 'credit_card' })
  add({ type: 'income', amount: 1299, categoryId: 'refund', accountId: accounts.card.id, occurredAt: at(addDays(startOfMonth(now), -33), [12, 14]), merchant: 'Amazon', note: 'Refund for returned shoes', method: 'credit_card' })
  add({ type: 'expense', amount: 3200, categoryId: 'gifts', accountId: accounts.bank.id, occurredAt: at(addDays(startOfMonth(now), -55), [18, 20]), merchant: 'Ferns N Petals', note: "Mom's birthday", method: 'upi' })
  add({ type: 'expense', amount: 18450, categoryId: 'insurance', accountId: accounts.bank.id, occurredAt: at(addDays(startOfMonth(now), -80), [10, 12]), merchant: 'Star Health', note: 'Annual health insurance premium', method: 'bank_transfer' })
  add({ type: 'expense', amount: 2400, categoryId: 'food', accountId: accounts.card.id, occurredAt: at(addDays(startOfDay(now), -9), [13, 14]), merchant: 'Truffles', note: 'Client lunch', method: 'credit_card', reimbursable: true, tags: ['work'] })
  add({ type: 'expense', amount: 1150, categoryId: 'transport', accountId: accounts.bank.id, occurredAt: at(addDays(startOfDay(now), -9), [9, 10]), merchant: 'Uber', note: 'Airport drop for client visit', method: 'upi', reimbursable: true, tags: ['work'] })

  // Recently detected payments waiting for confirmation.
  const today = startOfDay(now)
  add({ type: 'expense', amount: 349, categoryId: 'food', accountId: accounts.bank.id, occurredAt: Math.min(now, today + 13 * 3600 * 1000), merchant: 'Swiggy', method: 'upi', source: 'sms', status: 'pending', externalRef: 'UPI6107' + Math.floor(random() * 1e7) })
  add({ type: 'expense', amount: 1840, categoryId: 'groceries', accountId: accounts.card.id, occurredAt: addDays(today, -1) + 19 * 3600 * 1000, merchant: 'DMart', method: 'credit_card', source: 'sms', status: 'pending' })
  add({ type: 'income', amount: 2500, categoryId: 'gift_received', accountId: accounts.bank.id, occurredAt: addDays(today, -1) + 11 * 3600 * 1000, merchant: 'Rohan Mehta', note: 'Received via UPI', method: 'upi', source: 'sms', status: 'pending', externalRef: 'UPI6109' + Math.floor(random() * 1e7) })

  const inserted = await insertTransactionsBatch(drafts)

  transaction(() => {
    saveBudget({ name: 'Monthly spending', categoryId: null, amount: toPaise(110000), period: 'monthly', startDate: null, endDate: null, alertAt: 0.8, isSample: true })
    saveBudget({ name: 'Eating out', categoryId: 'food', amount: toPaise(16000), period: 'monthly', startDate: null, endDate: null, alertAt: 0.8, isSample: true })
    saveBudget({ name: 'Groceries', categoryId: 'groceries', amount: toPaise(12000), period: 'monthly', startDate: null, endDate: null, alertAt: 0.85, isSample: true })
    saveBudget({ name: 'Shopping', categoryId: 'shopping', amount: toPaise(8000), period: 'monthly', startDate: null, endDate: null, alertAt: 0.8, isSample: true })
    saveBudget({ name: 'Getting around', categoryId: 'transport', amount: toPaise(6500), period: 'monthly', startDate: null, endDate: null, alertAt: 0.8, isSample: true })
    saveBudget({ name: 'Weekend fun', categoryId: 'entertainment', amount: toPaise(1500), period: 'weekly', startDate: null, endDate: null, alertAt: 0.75, isSample: true })

    const emergency = saveGoal({ name: 'Emergency fund', icon: 'shield-check', hue: 'mint', targetAmount: toPaise(300000), targetDate: addMonths(now, 10), isSample: true })
    const laptop = saveGoal({ name: 'New laptop', icon: 'laptop', hue: 'iris', targetAmount: toPaise(160000), targetDate: addMonths(now, 5), isSample: true })
    const travel = saveGoal({ name: 'Japan trip', icon: 'plane', hue: 'coral', targetAmount: toPaise(220000), targetDate: addMonths(now, 14), isSample: true })
    const savings = saveGoal({ name: 'Personal savings', icon: 'piggy-bank', hue: 'gold', targetAmount: toPaise(100000), targetDate: null, isSample: true })
    for (let index = 5; index >= 0; index--) {
      const month = addDays(addMonths(startOfMonth(now), -index), 6)
      if (month > now) continue
      addContribution(emergency, toPaise(index === 5 ? 60000 : 15000 + (index % 2) * 2000), month, index === 5 ? 'Opening balance' : '')
      addContribution(laptop, toPaise(index === 5 ? 20000 : 8000), month)
      if (index < 4) addContribution(travel, toPaise(6000), month)
      if (index < 3) addContribution(savings, toPaise(5000), month)
    }

    const recurring: { name: string; amount: number; category: string; day: number; cadence: 'monthly' | 'quarterly' | 'yearly'; subscription: boolean; account: string; status?: 'suggested' }[] = [
      { name: 'Rent – Mr. Sharma', amount: 28000, category: 'rent', day: 3, cadence: 'monthly', subscription: false, account: accounts.bank.id },
      { name: 'Groww SIP', amount: 10000, category: 'investments', day: 5, cadence: 'monthly', subscription: false, account: accounts.bank.id },
      { name: 'ACT Fibernet', amount: 1179, category: 'bills', day: 8, cadence: 'monthly', subscription: false, account: accounts.bank.id },
      { name: 'BESCOM', amount: 2100, category: 'bills', day: 10, cadence: 'monthly', subscription: false, account: accounts.bank.id },
      { name: 'Airtel Postpaid', amount: 699, category: 'bills', day: 12, cadence: 'monthly', subscription: false, account: accounts.card.id },
      { name: 'Netflix', amount: 649, category: 'subscriptions', day: 15, cadence: 'monthly', subscription: true, account: accounts.card.id },
      { name: 'Spotify', amount: 119, category: 'subscriptions', day: 18, cadence: 'monthly', subscription: true, account: accounts.card.id },
      { name: 'YouTube Premium', amount: 149, category: 'subscriptions', day: 21, cadence: 'monthly', subscription: true, account: accounts.card.id },
      { name: 'iCloud+', amount: 75, category: 'subscriptions', day: 24, cadence: 'monthly', subscription: true, account: accounts.card.id },
      { name: 'Cult.fit', amount: 4500, category: 'fitness', day: 4, cadence: 'quarterly', subscription: true, account: accounts.card.id },
      { name: 'Star Health', amount: 18450, category: 'insurance', day: 15, cadence: 'yearly', subscription: false, account: accounts.bank.id },
      { name: 'Swiggy One', amount: 99, category: 'subscriptions', day: 26, cadence: 'monthly', subscription: true, account: accounts.bank.id, status: 'suggested' },
    ]
    for (const item of recurring) {
      let due = addDays(startOfMonth(now), item.day - 1)
      if (item.cadence === 'yearly') due = addMonths(addDays(startOfMonth(now), item.day - 1), 9)
      if (item.cadence === 'quarterly') due = addMonths(due, 3 - (new Date(now).getMonth() % 3))
      while (due < startOfDay(now)) due = addMonths(due, item.cadence === 'monthly' ? 1 : item.cadence === 'quarterly' ? 3 : 12)
      saveRecurring({
        name: item.name,
        merchant: item.name,
        amount: toPaise(item.amount),
        categoryId: item.category,
        accountId: item.account,
        cadence: item.cadence,
        nextDue: due,
        isSubscription: item.subscription,
        status: item.status ?? 'active',
        remindDaysBefore: 2,
        isSample: true,
      })
    }
  })
  notifyChanged('transactions', 'accounts', 'budgets', 'goals', 'recurring')
  return inserted
}

/** Deletes every record created as sample data. User-created records are never touched. */
export function clearSampleData(): void {
  transaction(() => {
    run('DELETE FROM transactions WHERE is_sample = 1')
    run('DELETE FROM budgets WHERE is_sample = 1')
    run('DELETE FROM goals WHERE is_sample = 1')
    run('DELETE FROM recurring_payments WHERE is_sample = 1')
    // Accounts last: user transactions recorded against a sample account keep it alive.
    run('DELETE FROM accounts WHERE is_sample = 1 AND id NOT IN (SELECT account_id FROM transactions UNION SELECT to_account_id FROM transactions WHERE to_account_id IS NOT NULL)')
    run('UPDATE accounts SET is_sample = 0 WHERE is_sample = 1')
  })
  notifyChanged('transactions', 'accounts', 'budgets', 'goals', 'recurring')
}

/**
 * Generates `count` additional synthetic transactions spread over two years, for stress-testing
 * lists, search, analytics and exports. They are marked as sample data so they can be cleared.
 */
export const STRESS_TAG = 'stress-test'

export async function generateStressData(count: number, now = Date.now()): Promise<{ inserted: number; milliseconds: number }> {
  const started = performance.now()
  const random = mulberry32(count)
  const accountRows = await import('./entities').then((module) => module.listAccounts())
  if (accountRows.length === 0) throw new Error('Add an account first.')
  const drafts: TransactionDraft[] = []
  for (let index = 0; index < count; index++) {
    const pattern = pick(random, patterns)
    const method = pick(random, pattern.methods)
    const account = pick(random, accountRows)
    drafts.push({
      type: 'expense',
      amount: toPaise(roundAmount(random, between(random, pattern.amount))),
      categoryId: pattern.categoryId,
      accountId: account.id,
      toAccountId: null,
      occurredAt: now - Math.floor(random() * 730) * 24 * 3600 * 1000 - Math.floor(random() * 86400) * 1000,
      merchant: pick(random, pattern.merchants),
      note: pattern.notes === undefined ? '' : pick(random, pattern.notes),
      tags: [STRESS_TAG],
      paymentMethod: method,
      source: 'sample',
      status: 'confirmed',
      reimbursable: false,
      receiptPath: null,
      externalRef: null,
      isSample: true,
    })
  }
  let inserted = 0
  for (let start = 0; start < drafts.length; start += 2000) {
    inserted += await insertTransactionsBatch(drafts.slice(start, start + 2000))
  }
  return { inserted, milliseconds: performance.now() - started }
}

/** Removes only the stress-test transactions, leaving sample and user data alone. */
export function clearStressData(): number {
  const removed = run("DELETE FROM transactions WHERE source = 'sample' AND tags LIKE ?", [`%"${STRESS_TAG}"%`]).changes
  // Ten thousand deleted rows leave megabytes of free pages behind; give the space back to the phone.
  if (removed > 1000) {
    run('VACUUM')
    run('PRAGMA wal_checkpoint(TRUNCATE)')
  }
  notifyChanged('transactions')
  return removed
}

export function stressDataCount(): number {
  return scalar<number>("SELECT COUNT(*) FROM transactions WHERE source = 'sample' AND tags LIKE ?", [`%"${STRESS_TAG}"%`]) ?? 0
}
