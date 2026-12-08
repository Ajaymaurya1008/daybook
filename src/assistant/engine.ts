import { categoryBreakdown, categoryTrend, netWorth, topMerchants, totalsFor } from '../data/analytics'
import { query } from '../data/db'
import { budgetProgress, getCategory, listAccounts, listBudgets, listCategories, listRecurring, saveBudget, deleteBudget, variableDailyRate } from '../data/entities'
import { generateInsights, type Insight } from '../data/insights'
import { refreshRecurringSuggestions } from '../data/recurring'
import {
  bulkUpdate,
  createTransaction,
  deleteTransactions,
  findDuplicateGroups,
  findTransactionsSync,
  forgetCategoryRule,
  learnCategory,
  suggestCategoryFor,
  summarize,
  type TransactionDraft,
  type TransactionFilter,
} from '../data/transactions'
import { merchantKey } from '../domain/categorize'
import { essentialCategoryIds, savingsCategoryIds } from '../domain/categories'
import { addMonths, comparisonRange, DAY, endOfDay, endOfMonth, monthName, shortDate, startOfMonth, type DateRange } from '../domain/dates'
import { formatMoney, percent, type Paise } from '../domain/money'
import { parsePhrase } from '../domain/phrase'
import { judgeExpense } from '../domain/unusual'
import { accountKindLabels, cadenceLabels, monthlyEquivalent, type Budget, type Transaction } from '../domain/types'
import type { IconName } from '../ui/icons'
import { thisMonth, type Intent, type Period } from './intent'

/**
 * Answers a parsed request with ordinary database queries and arithmetic. Each answer is split into
 * sections marked as actual figures, estimates or suggestions, so the screen can label them and
 * nobody mistakes a projection for something that happened.
 */

export type Basis = 'actual' | 'estimate' | 'suggestion'

/** Somewhere an answer can take the user. Screen names match the navigator. */
export interface Target {
  screen: string
  params?: object
}

export type AssistantAction =
  | { kind: 'create_transaction'; draft: TransactionDraft; accountName: string; categoryName: string }
  | { kind: 'create_budget'; input: Omit<Budget, 'id' | 'createdAt' | 'isSample'>; replacing?: Budget }
  | { kind: 'categorize'; ids: string[]; previous: { id: string; categoryId: string | null }[]; merchant: string; categoryId: string }

export type Block =
  | { type: 'text'; text: string }
  | { type: 'metric'; label: string; amount: Paise; detail?: string; tone?: 'positive' | 'negative' }
  | { type: 'bars'; items: { label: string; amount: Paise; hue: string; detail: string; target?: Target }[] }
  | { type: 'transactions'; items: Transaction[] }
  | { type: 'rows'; items: { icon: IconName; hue: string; title: string; subtitle?: string; value?: string; target?: Target }[] }
  | { type: 'action'; action: AssistantAction; summary: string; details: string[] }
  | { type: 'link'; label: string; icon: IconName; target: Target }

export interface Section {
  basis: Basis
  /** How this part was worked out, in one line. Shown under the section. */
  note?: string
  blocks: Block[]
}

export interface Answer {
  text: string
  sections: Section[]
  followUps: string[]
}

const money = (paise: Paise) => formatMoney(paise, { decimals: 'never' })
const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`

function rangeText(range: DateRange, now: number): string {
  const end = Math.min(range.end, endOfDay(now))
  const start = shortDate(range.start, now)
  const finish = shortDate(end, now)
  return start === finish ? start : `${start} – ${finish}`
}

function categoryName(id: string | null): string {
  return getCategory(id)?.name ?? 'Uncategorised'
}

function categoryVisual(id: string | null): { icon: IconName; hue: string } {
  const category = getCategory(id)
  return { icon: category?.icon ?? 'circle-dashed', hue: category?.hue ?? 'slate' }
}

function namesOf(ids: string[]): string {
  const names = ids.map((id) => categoryName(id))
  return names.length <= 2 ? names.join(' and ') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
}

/** Expense total for some categories, split-aware because it reads transaction_lines. */
function categorySpend(range: DateRange, ids: string[]): { amount: Paise; count: number } {
  const totals = categoryBreakdown(range).filter((item) => ids.includes(item.categoryId))
  return { amount: totals.reduce((sum, item) => sum + item.amount, 0), count: totals.reduce((sum, item) => sum + item.count, 0) }
}

function changeSentence(current: Paise, previous: Paise, phrase: string): string {
  if (previous === 0) return current === 0 ? `Nothing ${phrase} either.` : `Nothing was spent ${phrase}, so there is nothing to compare with.`
  const delta = current - previous
  if (Math.abs(delta) < 100) return `About the same as ${phrase}.`
  return `${money(Math.abs(delta))} ${delta > 0 ? 'more' : 'less'} than ${phrase} (${delta > 0 ? '+' : '−'}${percent(Math.abs(delta) / previous)}).`
}

function filterFor(period: Period | undefined, extra: Partial<TransactionFilter> = {}): TransactionFilter {
  return { ...(period !== undefined ? { from: period.range.start, to: Math.min(period.range.end, endOfDay(Date.now())) } : {}), ...extra }
}

function defaultAccount() {
  const accounts = listAccounts()
  return accounts.find((account) => account.kind === 'bank') ?? accounts[0]
}

/** Budget "may run over" insights are projections, not records, so they go in an estimate section. */
const isForecast = (insight: Insight) => insight.id.startsWith('budget-')
const insightRow = (insight: Insight) => ({ icon: insight.icon, hue: insight.tone === 'positive' ? 'mint' : insight.tone === 'negative' ? 'coral' : insight.tone === 'warning' ? 'amber' : 'iris', title: insight.title, subtitle: insight.detail })

// Answers --------------------------------------------------------------------------------------------

function help(): Answer {
  return {
    text: 'I answer questions about the money in Daybook, using your transactions on this phone. Every total is calculated from your records, not guessed.',
    sections: [
      {
        basis: 'actual',
        blocks: [
          {
            type: 'rows',
            items: [
              { icon: 'chart-pie', hue: 'iris', title: 'Totals and breakdowns', subtitle: '“How much did I spend on food last month?”' },
              { icon: 'trending-up', hue: 'coral', title: 'Comparisons and trends', subtitle: '“Did my grocery spending go up?”' },
              { icon: 'repeat', hue: 'teal', title: 'Subscriptions and bills', subtitle: '“Which subscriptions are recurring?”' },
              { icon: 'piggy-bank', hue: 'mint', title: 'Saving and budgets', subtitle: '“How much can I save this month?”' },
              { icon: 'search', hue: 'sky', title: 'Finding transactions', subtitle: '“Find Uber rides in October”' },
              { icon: 'pencil', hue: 'amber', title: 'Making changes, after you confirm', subtitle: '“Spent 450 on lunch” · “Set a budget of 6000 for food”' },
            ],
          },
        ],
      },
    ],
    followUps: ['How much did I spend this month?', 'Where did most of my money go?', 'Anything unusual?'],
  }
}

function spend(intent: Extract<Intent, { kind: 'spend' }>, now: number): Answer {
  const { period, categoryIds, merchant } = intent
  const when = rangeText(period.range, now)
  if (merchant !== undefined) {
    const filter = filterFor(period, { search: merchant, types: ['expense'], status: 'confirmed' })
    const totals = summarize(filter)
    const items = findTransactionsSync({ ...filter, sort: 'largest', limit: 5 })
    if (totals.count === 0) {
      return {
        text: `I found no confirmed expenses matching “${merchant}” ${period.label}.`,
        sections: [{ basis: 'actual', blocks: [{ type: 'link', label: 'Search all transactions', icon: 'search', target: { screen: 'Transactions', params: { filter: { search: merchant } } } }] }],
        followUps: [`Find ${merchant}`, 'Which merchants do I spend most at?'],
      }
    }
    return {
      text: `You spent ${money(totals.expense)} on “${merchant}” ${period.label}, across ${plural(totals.count, 'transaction')}.`,
      sections: [
        {
          basis: 'actual',
          note: `Confirmed expenses whose merchant, note or tags match “${merchant}”, ${when}.`,
          blocks: [
            { type: 'metric', label: `Spent · ${merchant}`, amount: totals.expense, detail: `${plural(totals.count, 'transaction')} · ${when}` },
            { type: 'transactions', items },
            { type: 'link', label: 'See them all', icon: 'list', target: { screen: 'Transactions', params: { filter } } },
          ],
        },
      ],
      followUps: ['Which merchants do I spend most at?', 'Compare my spending with last month'],
    }
  }

  if (categoryIds.length > 0) {
    const { amount, count } = categorySpend(period.range, categoryIds)
    const name = namesOf(categoryIds)
    const merchants = findTransactionsSync(filterFor(period, { categoryIds, types: ['expense'], status: 'confirmed' }))
    const byMerchant = new Map<string, Paise>()
    for (const item of merchants) if (item.merchant.length > 0) byMerchant.set(item.merchant, (byMerchant.get(item.merchant) ?? 0) + item.amount)
    const top = [...byMerchant.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3)
    const blocks: Block[] = [{ type: 'metric', label: `${name} · ${period.label}`, amount, detail: `${plural(count, 'transaction')} · ${when}` }]
    let text = amount === 0 ? `Nothing was spent on ${name} ${period.label}.` : `You spent ${money(amount)} on ${name} ${period.label}.`
    if (!period.explicit || period.label === 'this month') {
      const { previous, phrase } = comparisonRange(period.range, now)
      const before = categorySpend(previous, categoryIds).amount
      text += ` ${changeSentence(amount, before, phrase)}`
    }
    if (top.length > 0) blocks.push({ type: 'text', text: `Mostly at ${top.map(([merchant, total]) => `${merchant} (${money(total)})`).join(', ')}.` })
    if (categoryIds.length === 1) blocks.push({ type: 'link', label: `Open ${name}`, icon: 'chart-pie', target: { screen: 'CategoryDetail', params: { categoryId: categoryIds[0], range: period.range, title: name } } })
    return {
      text,
      sections: [{ basis: 'actual', note: `Confirmed expenses in ${name}, ${when}. Split transactions count only their ${name} part.`, blocks }],
      followUps: [`Did my ${name.toLowerCase()} spending increase?`, `Biggest ${name.toLowerCase()} expenses ${period.label}`, `Suggest budget changes`],
    }
  }

  const totals = totalsFor({ start: period.range.start, end: Math.min(period.range.end, endOfDay(now)) })
  const { previous, phrase } = comparisonRange(period.range, now)
  const before = totalsFor(previous)
  const top = categoryBreakdown(period.range).slice(0, 3)
  return {
    text: `You spent ${money(totals.expense)} ${period.label}. ${changeSentence(totals.expense, before.expense, phrase)}`,
    sections: [
      {
        basis: 'actual',
        note: `Confirmed expenses, ${when}. Transfers between your own accounts are not spending.`,
        blocks: [
          { type: 'metric', label: `Spent · ${period.label}`, amount: totals.expense, detail: `${when}` },
          ...(top.length > 0 ? [{ type: 'bars' as const, items: top.map((item) => ({ label: categoryName(item.categoryId), amount: item.amount, hue: categoryVisual(item.categoryId).hue, detail: percent(item.share), target: { screen: 'CategoryDetail', params: { categoryId: item.categoryId, range: period.range } } })) }] : []),
        ],
      },
    ],
    followUps: ['Where did most of my money go?', 'How much can I save this month?', 'Show my biggest transactions'],
  }
}

function income(period: Period, now: number): Answer {
  const totals = totalsFor({ start: period.range.start, end: Math.min(period.range.end, endOfDay(now)) })
  const sources = categoryBreakdown(period.range, 'income').slice(0, 4)
  return {
    text: totals.income === 0 ? `No income is recorded ${period.label}.` : `You received ${money(totals.income)} ${period.label}${totals.savingsRate !== undefined ? ` and kept ${percent(Math.max(0, totals.savingsRate))} of it` : ''}.`,
    sections: [
      {
        basis: 'actual',
        note: `Confirmed income, ${rangeText(period.range, now)}. Money moved between your own accounts is not income.`,
        blocks: [
          { type: 'metric', label: `Income · ${period.label}`, amount: totals.income, tone: 'positive' },
          ...(sources.length > 0 ? [{ type: 'bars' as const, items: sources.map((item) => ({ label: categoryName(item.categoryId), amount: item.amount, hue: categoryVisual(item.categoryId).hue, detail: percent(item.share) })) }] : []),
        ],
      },
    ],
    followUps: ['How much did I spend this month?', 'How much can I save this month?'],
  }
}

function breakdown(period: Period, now: number): Answer {
  const items = categoryBreakdown(period.range)
  if (items.length === 0) return { text: `There are no confirmed expenses ${period.label}.`, sections: [], followUps: ['How much did I spend last month?'] }
  const total = items.reduce((sum, item) => sum + item.amount, 0)
  const first = items[0]!
  const top3 = items.slice(0, 3).reduce((sum, item) => sum + item.share, 0)
  return {
    text: `${categoryName(first.categoryId)} took the most ${period.label}: ${money(first.amount)}, or ${percent(first.share)} of ${money(total)} spent. Your top three categories made up ${percent(top3)}.`,
    sections: [
      {
        basis: 'actual',
        note: `Confirmed expenses by category, ${rangeText(period.range, now)}.`,
        blocks: [{ type: 'bars', items: items.slice(0, 6).map((item) => ({ label: categoryName(item.categoryId), amount: item.amount, hue: categoryVisual(item.categoryId).hue, detail: `${percent(item.share)} · ${plural(item.count, 'txn')}`, target: { screen: 'CategoryDetail', params: { categoryId: item.categoryId, range: period.range } } })) }],
      },
    ],
    followUps: [`How much did I spend on ${categoryName(first.categoryId).toLowerCase()}?`, 'Which merchants do I spend most at?', 'Suggest budget changes'],
  }
}

function compare(intent: Extract<Intent, { kind: 'compare' }>, now: number): Answer {
  const { current, previous, phrase, label } = comparisonRange(intent.period.range, now)
  const ids = intent.categoryIds
  if (ids.length > 0) {
    const name = namesOf(ids)
    const a = categorySpend(current, ids).amount
    const b = categorySpend(previous, ids).amount
    const trend = ids.length === 1 ? categoryTrend(ids[0]!, 6, now) : []
    const verdict = b === 0 ? '' : a > b * 1.05 ? 'Yes, it went up. ' : a < b * 0.95 ? 'No, it went down. ' : 'It stayed about the same. '
    return {
      text: b === 0 ? `${name}: ${money(a)} ${intent.period.label}. ${changeSentence(a, b, phrase)}` : `${verdict}${name}: ${money(a)} ${intent.period.label}, ${money(Math.abs(a - b))} ${a >= b ? 'more' : 'less'} than ${phrase} (${money(b)}, ${a >= b ? '+' : '−'}${percent(Math.abs(a - b) / b)}).`,
      sections: [
        {
          basis: 'actual',
          note: `${rangeText(current, now)} ${label} (${rangeText(previous, now)}).`,
          blocks: [
            { type: 'metric', label: `${name} · ${intent.period.label}`, amount: a },
            { type: 'metric', label: `${name} · ${phrase}`, amount: b },
            ...(trend.length > 0 ? [{ type: 'bars' as const, items: trend.map((point) => ({ label: monthName(point.month), amount: point.amount, hue: categoryVisual(ids[0]!).hue, detail: point.month === startOfMonth(now) ? 'so far' : '' })) }] : []),
          ],
        },
      ],
      followUps: [`How much did I spend on ${name.toLowerCase()} this year?`, 'Suggest budget changes'],
    }
  }
  const a = totalsFor(current)
  const b = totalsFor(previous)
  const beforeByCategory = new Map(categoryBreakdown(previous).map((item) => [item.categoryId, item.amount]))
  const currentByCategory = categoryBreakdown(current)
  const movers = currentByCategory
    .map((item) => ({ id: item.categoryId, delta: item.amount - (beforeByCategory.get(item.categoryId) ?? 0) }))
    .concat([...beforeByCategory.entries()].filter(([id]) => !currentByCategory.some((item) => item.categoryId === id)).map(([id, amount]) => ({ id, delta: -amount })))
    .filter((item) => Math.abs(item.delta) >= 10000)
    .sort((x, y) => Math.abs(y.delta) - Math.abs(x.delta))
    .slice(0, 4)
  return {
    text: `You spent ${money(a.expense)} ${intent.period.label}. ${changeSentence(a.expense, b.expense, phrase)}`,
    sections: [
      {
        basis: 'actual',
        note: `${rangeText(current, now)} ${label} (${rangeText(previous, now)}). Like-for-like days, so a half-finished month is not compared with a whole one.`,
        blocks: [
          { type: 'metric', label: `Spent · ${intent.period.label}`, amount: a.expense },
          { type: 'metric', label: `Spent · ${phrase}`, amount: b.expense },
          ...(movers.length > 0
            ? [{ type: 'rows' as const, items: movers.map((item) => ({ ...categoryVisual(item.id), title: categoryName(item.id), subtitle: item.delta > 0 ? 'Up' : 'Down', value: `${item.delta > 0 ? '+' : '−'}${money(Math.abs(item.delta))}` })) }]
            : []),
        ],
      },
    ],
    followUps: ['Where did most of my money go?', 'Anything unusual?'],
  }
}

function topTransactions(intent: Extract<Intent, { kind: 'top_transactions' }>, now: number): Answer {
  const { period, categoryIds } = intent
  const items = findTransactionsSync(filterFor(period, { types: ['expense'], status: 'confirmed', sort: 'largest', limit: 6, ...(categoryIds.length > 0 ? { categoryIds } : {}) }))
  const scope = categoryIds.length > 0 ? `${namesOf(categoryIds)} expenses` : 'expenses'
  if (items.length === 0) return { text: `No ${scope} ${period.label}.`, sections: [], followUps: ['Show my biggest transactions last month'] }
  const first = items[0]!
  return {
    text: `Your largest ${scope} ${period.label} was ${money(first.amount)}${first.merchant.length > 0 ? ` at ${first.merchant}` : ''} on ${shortDate(first.occurredAt, now)}.`,
    sections: [{ basis: 'actual', note: `Confirmed ${scope}, largest first, ${rangeText(period.range, now)}.`, blocks: [{ type: 'transactions', items }] }],
    followUps: ['Anything unusual?', 'Where did most of my money go?'],
  }
}

function merchantsAnswer(period: Period, now: number): Answer {
  const items = topMerchants(period.range, 6)
  if (items.length === 0) return { text: `No merchant spending ${period.label}.`, sections: [], followUps: [] }
  return {
    text: `You spent the most at ${items[0]!.merchant} ${period.label}: ${money(items[0]!.amount)} over ${plural(items[0]!.count, 'payment')}.`,
    sections: [
      {
        basis: 'actual',
        note: `Confirmed expenses grouped by merchant, ${rangeText(period.range, now)}.`,
        blocks: [{ type: 'bars', items: items.map((item) => ({ label: item.merchant, amount: item.amount, hue: 'iris', detail: plural(item.count, 'payment'), target: { screen: 'MerchantDetail', params: { merchantKey: item.merchantKey, merchant: item.merchant } } })) }],
      },
    ],
    followUps: [`How much did I spend at ${items[0]!.merchant} this year?`, 'Which subscriptions are recurring?'],
  }
}

function subscriptions(now: number): Answer {
  refreshRecurringSuggestions(now)
  const all = listRecurring(['active', 'paused', 'suggested'])
  const confirmed = all.filter((item) => item.status !== 'suggested')
  const suggested = all.filter((item) => item.status === 'suggested')
  // Spreading yearly plans over 12 months leaves paise that mean nothing; round to the rupee.
  const monthly = Math.round(confirmed.filter((item) => item.status === 'active').reduce((sum, item) => sum + monthlyEquivalent(item.amount, item.cadence), 0) / 100) * 100
  const row = (item: (typeof all)[number]) => ({
    ...categoryVisual(item.categoryId),
    title: item.name,
    subtitle: `${cadenceLabels[item.cadence]}${item.status === 'paused' ? ' · paused' : ` · next ${shortDate(item.nextDue, now)}`}`,
    value: money(item.amount),
    target: { screen: 'RecurringEdit', params: { id: item.id } },
  })
  const sections: Section[] = []
  if (confirmed.length > 0) {
    sections.push({
      basis: 'actual',
      note: 'Bills and subscriptions you have confirmed. Yearly and quarterly plans are spread across months for the monthly cost.',
      blocks: [{ type: 'metric', label: 'Recurring cost per month', amount: monthly, detail: `${plural(confirmed.filter((item) => item.status === 'active').length, 'active payment')}` }, { type: 'rows', items: confirmed.slice(0, 8).map(row) }],
    })
  }
  if (suggested.length > 0) {
    sections.push({
      basis: 'estimate',
      note: 'Detected from payments that repeat at a steady interval. Not confirmed, so not counted above.',
      blocks: [{ type: 'rows', items: suggested.slice(0, 6).map(row) }, { type: 'link', label: 'Review suggestions', icon: 'list-checks', target: { screen: 'Recurring' } }],
    })
  }
  const subs = confirmed.filter((item) => item.isSubscription && item.status === 'active')
  return {
    text:
      confirmed.length === 0 && suggested.length === 0
        ? 'No repeating payments yet. Daybook spots them after the same payment shows up at a steady interval two or three times.'
        : `You have ${plural(confirmed.filter((item) => item.status === 'active').length, 'active recurring payment')} costing about ${money(monthly)} a month${subs.length > 0 ? `, ${plural(subs.length, 'subscription')} among them` : ''}.${suggested.length === 1 ? ' 1 more looks recurring but isn’t confirmed.' : suggested.length > 1 ? ` ${suggested.length} more look recurring but aren’t confirmed.` : ''}`,
    sections,
    followUps: ['How much can I save this month?', 'Suggest budget changes'],
  }
}

function savings(now: number): Answer {
  const month = thisMonth(now)
  const actual = totalsFor(month.range)
  const monthEnd = endOfMonth(now)
  const daysLeft = Math.max(0, Math.round((monthEnd - now) / DAY))
  const lastMonthStart = addMonths(startOfMonth(now), -1)
  const lastMonth = totalsFor({ start: lastMonthStart, end: endOfMonth(lastMonthStart) })
  const upcoming = listRecurring(['active']).filter((item) => item.nextDue > now && item.nextDue <= monthEnd)
  const upcomingTotal = upcoming.reduce((sum, item) => sum + item.amount, 0)
  const dailyRate = variableDailyRate(null, now)
  const variable = Math.round(dailyRate * daysLeft)
  const projectedSpend = actual.expense + variable + upcomingTotal
  // Salary usually lands once a month. If none has arrived yet, assume last month's income.
  const incomeAssumed = actual.income === 0 && lastMonth.income > 0
  const expectedIncome = incomeAssumed ? lastMonth.income : actual.income
  const projected = expectedIncome - projectedSpend

  const discretionary = categoryBreakdown(month.range)
    .filter((item) => !essentialCategoryIds.has(item.categoryId) && !savingsCategoryIds.has(item.categoryId) && item.categoryId !== 'rent' && item.categoryId !== 'emi')
    .slice(0, 3)
    .map((item) => ({ ...item, trim: Math.round(variableDailyRate(item.categoryId, now) * daysLeft * 0.2) }))
    .filter((item) => item.trim >= 5000)

  const sections: Section[] = [
    {
      basis: 'actual',
      note: `Recorded so far, ${rangeText(month.range, now)}.`,
      blocks: [
        { type: 'metric', label: 'Income so far', amount: actual.income, tone: 'positive' },
        { type: 'metric', label: 'Spent so far', amount: actual.expense },
      ],
    },
    {
      basis: 'estimate',
      note: `Day-to-day spending at your last-28-day pace (${money(dailyRate)}/day) for ${plural(daysLeft, 'day')}, plus scheduled bills due before ${shortDate(monthEnd, now)}.${incomeAssumed ? ' No income has arrived this month, so last month’s income is assumed.' : ' Income assumes nothing more arrives.'}`,
      blocks: [
        { type: 'metric', label: 'Likely spending for the month', amount: projectedSpend, detail: `${money(actual.expense)} so far + ${money(variable)} day-to-day + ${money(upcomingTotal)} in bills` },
        { type: 'metric', label: 'Likely left over', amount: projected, tone: projected >= 0 ? 'positive' : 'negative', detail: incomeAssumed ? `Using ${money(expectedIncome)}, last month’s income` : undefined },
        ...(upcoming.length > 0 ? [{ type: 'rows' as const, items: upcoming.slice(0, 5).map((item) => ({ ...categoryVisual(item.categoryId), title: item.name, subtitle: `Due ${shortDate(item.nextDue, now)}`, value: money(item.amount) })) }] : []),
      ],
    },
  ]
  if (discretionary.length > 0) {
    const extra = discretionary.reduce((sum, item) => sum + item.trim, 0)
    sections.push({
      basis: 'suggestion',
      note: 'A 20% cut to your usual pace in flexible categories for the rest of the month.',
      blocks: [
        { type: 'text', text: `Spending 20% less on ${namesOf(discretionary.map((item) => item.categoryId))} until month end would keep about ${money(extra)} more.` },
        { type: 'rows', items: discretionary.map((item) => ({ ...categoryVisual(item.categoryId), title: categoryName(item.categoryId), subtitle: `${money(item.amount)} so far`, value: `+${money(item.trim)}` })) },
      ],
    })
  }
  return {
    text:
      expectedIncome === 0
        ? 'There is no income recorded this month or last, so I can’t estimate savings. Add your income and ask again.'
        : `If spending carries on at your usual pace, you’d have about ${money(projected)} left at the end of ${monthName(now)}. That is an estimate; the actual figures so far are below.`,
    sections,
    followUps: ['Suggest budget changes', 'Which subscriptions are recurring?'],
  }
}

const roundUp = (paise: Paise, step: Paise) => Math.ceil(paise / step) * step

function budgetReview(now: number): Answer {
  const progress = budgetProgress(now)
  const first = addMonths(startOfMonth(now), -3)
  const last = startOfMonth(now) - 1
  const averages = new Map(
    query<{ category_id: string; amount: number }>(
      "SELECT category_id, SUM(amount) AS amount FROM transaction_lines WHERE type = 'expense' AND status = 'confirmed' AND category_id IS NOT NULL AND occurred_at BETWEEN ? AND ? GROUP BY category_id",
      [first, last],
    ).map((row) => [row.category_id, Math.round(row.amount / 3)]),
  )
  const budgets = listBudgets()
  const sections: Section[] = []

  if (progress.length > 0) {
    sections.push({
      basis: 'actual',
      note: 'Spent in each budget’s current period.',
      blocks: [
        {
          type: 'rows',
          items: progress.map((item) => ({
            ...(item.budget.categoryId === null ? { icon: 'wallet' as IconName, hue: 'iris' } : categoryVisual(item.budget.categoryId)),
            title: item.budget.name,
            subtitle: item.ratio >= 1 ? `Over by ${money(-item.remaining)}` : `${money(item.remaining)} left`,
            value: `${money(item.spent)} / ${money(item.budget.amount)}`,
            target: { screen: 'BudgetEdit', params: { id: item.budget.id } },
          })),
        },
      ],
    })
    const atRisk = progress.filter((item) => item.ratio < 1 && item.projected > item.budget.amount)
    if (atRisk.length > 0) {
      sections.push({
        basis: 'estimate',
        note: 'Projected at your last-28-day pace. Rent, EMIs and scheduled bills are not extrapolated.',
        blocks: atRisk.map((item) => ({ type: 'metric' as const, label: `${item.budget.name} · likely by period end`, amount: item.projected, tone: 'negative' as const, detail: `Limit ${money(item.budget.amount)}` })),
      })
    }
  }

  const ideas: { block: Block; why: string }[] = []
  for (const budget of budgets) {
    if (budget.categoryId === null || budget.period !== 'monthly') continue
    const average = averages.get(budget.categoryId) ?? 0
    if (average > budget.amount * 1.1) {
      const amount = roundUp(average, 50000)
      ideas.push({ why: 'raise', block: { type: 'action', summary: `Raise ${budget.name} to ${money(amount)}`, details: [`You’ve averaged ${money(average)} a month over the last 3 months, above the ${money(budget.amount)} limit.`, 'A limit you always miss stops being useful.'], action: { kind: 'create_budget', input: { name: budget.name, categoryId: budget.categoryId, amount, period: 'monthly', startDate: null, endDate: null, alertAt: budget.alertAt }, replacing: budget } } })
    } else if (average > 0 && average < budget.amount * 0.6) {
      const amount = roundUp(average * 1.1, 50000)
      ideas.push({ why: 'lower', block: { type: 'action', summary: `Lower ${budget.name} to ${money(amount)}`, details: [`You’ve averaged ${money(average)} a month over the last 3 months, well under the ${money(budget.amount)} limit.`, 'A tighter limit warns you sooner when spending creeps up.'], action: { kind: 'create_budget', input: { name: budget.name, categoryId: budget.categoryId, amount, period: 'monthly', startDate: null, endDate: null, alertAt: budget.alertAt }, replacing: budget } } })
    }
  }
  const budgeted = new Set(budgets.map((budget) => budget.categoryId))
  const unbudgeted = [...averages.entries()]
    .filter(([id, amount]) => !budgeted.has(id) && !essentialCategoryIds.has(id) && !savingsCategoryIds.has(id) && id !== 'rent' && id !== 'emi' && id !== 'cash_withdrawal' && amount >= 300000)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 2)
  for (const [id, average] of unbudgeted) {
    const amount = roundUp(average * 0.9, 50000)
    const name = categoryName(id)
    ideas.push({ why: 'new', block: { type: 'action', summary: `Add a ${money(amount)} monthly budget for ${name}`, details: [`You’ve averaged ${money(average)} a month on ${name} over the last 3 months, with no budget.`, 'This is about 10% under that average.'], action: { kind: 'create_budget', input: { name, categoryId: id, amount, period: 'monthly', startDate: null, endDate: null, alertAt: 0.8 } } } })
  }
  if (ideas.length > 0) sections.push({ basis: 'suggestion', note: 'Based on your 3-month averages. Nothing changes until you confirm.', blocks: ideas.slice(0, 4).map((idea) => idea.block) })

  return {
    text:
      progress.length === 0 && ideas.length === 0
        ? 'You have no budgets yet, and there isn’t enough steady spending in flexible categories to suggest one.'
        : `${progress.length > 0 ? `${plural(progress.filter((item) => item.ratio >= 1).length, 'budget')} over the limit, ${progress.filter((item) => item.ratio < 1 && item.projected > item.budget.amount).length} likely to go over.` : 'You have no budgets yet.'}${ideas.length > 0 ? ` I have ${plural(Math.min(ideas.length, 4), 'suggestion')} from your recent spending.` : ''}`,
    sections,
    followUps: ['How much can I save this month?', 'Where did most of my money go?'],
  }
}

function unusual(now: number): Answer {
  const since = now - 30 * DAY
  const candidates = query<{ id: string; amount: number; category_id: string }>(
    "SELECT id, amount, category_id FROM transactions WHERE type = 'expense' AND status = 'confirmed' AND category_id IS NOT NULL AND amount >= 100000 AND occurred_at >= ? ORDER BY amount DESC LIMIT 20",
    [since],
  )
  const flagged: { id: string; multiple: number; typical: Paise }[] = []
  for (const row of candidates) {
    const history = query<{ amount: number }>("SELECT amount FROM transactions WHERE type = 'expense' AND status = 'confirmed' AND category_id = ? AND id <> ? AND occurred_at BETWEEN ? AND ?", [row.category_id, row.id, now - 180 * DAY, now]).map((item) => item.amount)
    const verdict = judgeExpense(row.amount, history)
    if (verdict.unusual) flagged.push({ id: row.id, multiple: verdict.multiple, typical: verdict.typical })
  }
  const items = flagged.length === 0 ? [] : findTransactionsSync({ from: since }).filter((item) => flagged.some((flag) => flag.id === item.id))
  const rises = generateInsights({ start: startOfMonth(now), end: endOfMonth(now) }, now).filter((insight) => insight.tone === 'negative' || insight.tone === 'warning')
  const sections: Section[] = []
  if (items.length > 0) {
    sections.push({
      basis: 'actual',
      note: 'Expenses in the last 30 days at least 3× the usual amount for their category over 6 months.',
      blocks: [
        { type: 'transactions', items },
        { type: 'text', text: flagged.map((flag) => { const item = items.find((entry) => entry.id === flag.id); return item === undefined ? '' : `${item.merchant || categoryName(item.categoryId)}: about ${Math.round(flag.multiple)}× your usual ${money(flag.typical)}.` }).filter((line) => line.length > 0).join(' ') },
      ],
    })
  }
  const changes = rises.filter((insight) => !isForecast(insight))
  const forecasts = rises.filter(isForecast)
  if (changes.length > 0) sections.push({ basis: 'actual', note: 'This month compared with the same days last month.', blocks: [{ type: 'rows', items: changes.slice(0, 4).map(insightRow) }] })
  if (forecasts.length > 0) sections.push({ basis: 'estimate', note: 'Projected at your last-28-day pace.', blocks: [{ type: 'rows', items: forecasts.map(insightRow) }] })
  return {
    text: items.length === 0 && rises.length === 0 ? 'Nothing stands out. No expense in the last 30 days is far above your usual for its category, and no category jumped this month.' : `${items.length > 0 ? `${plural(items.length, 'expense')} in the last 30 days ${items.length === 1 ? 'is' : 'are'} far above your usual. ` : ''}${rises.length > 0 ? `${plural(rises.length, 'change')} this month worth a look.` : ''}`.trim(),
    sections,
    followUps: ['Any duplicate entries?', 'Compare my spending with last month'],
  }
}

function balance(): Answer {
  const worth = netWorth()
  const accounts = listAccounts()
  return {
    text: `Across ${plural(accounts.length, 'account')}, you have ${money(worth.assets)}${worth.liabilities > 0 ? ` and owe ${money(worth.liabilities)}, so your net position is ${money(worth.total)}` : ''}.`,
    sections: [
      {
        basis: 'actual',
        note: 'Opening balances plus every recorded transaction. Only as accurate as what’s recorded in Daybook.',
        blocks: [
          { type: 'metric', label: 'Net position', amount: worth.total, tone: worth.total >= 0 ? 'positive' : 'negative' },
          { type: 'rows', items: accounts.map((account) => ({ icon: account.kind === 'credit_card' ? 'credit-card' : account.kind === 'wallet' ? 'wallet' : account.kind === 'cash' ? 'banknote' : 'landmark', hue: account.hue, title: account.name, subtitle: accountKindLabels[account.kind], value: formatMoney(worth.accounts.find((item) => item.id === account.id)?.balance ?? 0) })) },
        ],
      },
    ],
    followUps: ['How much did I spend this month?', 'How much can I save this month?'],
  }
}

function summary(period: Period, now: number): Answer {
  const range = { start: period.range.start, end: Math.min(period.range.end, endOfDay(now)) }
  const totals = totalsFor(range)
  const top = categoryBreakdown(range).slice(0, 4)
  const largest = findTransactionsSync({ from: range.start, to: range.end, types: ['expense'], status: 'confirmed', sort: 'largest', limit: 1 })[0]
  const insights = generateInsights(period.range, now).slice(0, 3)
  return {
    text: `${period.label[0]!.toUpperCase()}${period.label.slice(1)}: ${money(totals.income)} in, ${money(totals.expense)} out, ${totals.net >= 0 ? `${money(totals.net)} kept` : `${money(-totals.net)} more out than in`}${totals.savingsRate !== undefined && totals.net > 0 ? ` (${percent(totals.savingsRate)} of income)` : ''}.`,
    sections: [
      {
        basis: 'actual',
        note: `${plural(totals.count, 'confirmed transaction')}, ${rangeText(range, now)}.`,
        blocks: [
          { type: 'metric', label: 'Income', amount: totals.income, tone: 'positive' },
          { type: 'metric', label: 'Spent', amount: totals.expense },
          ...(top.length > 0 ? [{ type: 'bars' as const, items: top.map((item) => ({ label: categoryName(item.categoryId), amount: item.amount, hue: categoryVisual(item.categoryId).hue, detail: percent(item.share) })) }] : []),
          ...(largest !== undefined ? [{ type: 'text' as const, text: `Largest expense: ${money(largest.amount)}${largest.merchant.length > 0 ? ` at ${largest.merchant}` : ''} on ${shortDate(largest.occurredAt, now)}.` }] : []),
          ...(insights.filter((insight) => !isForecast(insight)).length > 0 ? [{ type: 'rows' as const, items: insights.filter((insight) => !isForecast(insight)).map(insightRow) }] : []),
          { type: 'link', label: 'Export a PDF or Excel report', icon: 'file-down', target: { screen: 'ExportData' } },
        ],
      },
      ...(insights.some(isForecast) ? [{ basis: 'estimate' as const, note: 'Projected at your last-28-day pace.', blocks: [{ type: 'rows' as const, items: insights.filter(isForecast).map(insightRow) }] }] : []),
    ],
    followUps: ['Compare my spending with last month', 'Anything unusual?'],
  }
}

function find(intent: Extract<Intent, { kind: 'find' }>, now: number): Answer {
  const filter = filterFor(intent.period, { search: intent.search })
  const totals = summarize(filter)
  const items = findTransactionsSync({ ...filter, limit: 8 })
  const when = intent.period !== undefined ? ` ${intent.period.label}` : ''
  if (totals.count === 0) return { text: `Nothing matches “${intent.search}”${when}.`, sections: [], followUps: ['Show my biggest transactions'] }
  return {
    text: `${plural(totals.count, 'transaction')} match “${intent.search}”${when}${totals.expense > 0 ? `, ${money(totals.expense)} spent` : ''}${totals.income > 0 ? `, ${money(totals.income)} received` : ''}.`,
    sections: [
      {
        basis: 'actual',
        note: intent.period !== undefined ? rangeText(intent.period.range, now) : 'All dates. Includes pending entries.',
        blocks: [{ type: 'transactions', items }, ...(totals.count > items.length ? [{ type: 'link' as const, label: `See all ${totals.count}`, icon: 'list' as IconName, target: { screen: 'Transactions', params: { filter } } }] : [])],
      },
    ],
    followUps: [`How much did I spend at ${intent.search} this year?`],
  }
}

function duplicates(now: number): Answer {
  const groups = findDuplicateGroups(10)
  if (groups.length === 0) return { text: 'I found no likely duplicates: no two entries share the same amount and merchant within the same hour.', sections: [], followUps: ['Anything unusual?'] }
  return {
    text: `${plural(groups.length, 'group')} of entries look like possible duplicates. Open one to check it before deleting anything.`,
    sections: [
      {
        basis: 'suggestion',
        note: 'Same amount and merchant within the same hour. Two genuine purchases can look like this too.',
        blocks: [
          {
            type: 'rows',
            items: groups.map((group) => {
              const item = group[0]!
              return { ...categoryVisual(item.categoryId), title: item.merchant || categoryName(item.categoryId), subtitle: `${group.length} entries · ${shortDate(item.occurredAt, now)}`, value: money(item.amount), target: { screen: 'TransactionDetail', params: { id: group[group.length - 1]!.id } } }
            }),
          },
        ],
      },
    ],
    followUps: ['Anything unusual?'],
  }
}

function proposeTransaction(text: string, now: number): Answer {
  const accounts = listAccounts()
  const parsed = parsePhrase(text, now, accounts)
  if (parsed.kind !== 'entry' || parsed.entry.amount === undefined) return { text: 'I couldn’t find an amount in that. Try “Spent 450 on lunch”.', sections: [], followUps: [] }
  const entry = parsed.entry
  const account = accounts.find((item) => item.id === entry.accountId) ?? defaultAccount()
  if (account === undefined) return { text: 'Add an account first, then I can record this.', sections: [{ basis: 'actual', blocks: [{ type: 'link', label: 'Add an account', icon: 'landmark', target: { screen: 'AccountEdit' } }] }], followUps: [] }
  const type = entry.type === 'transfer' ? 'expense' : entry.type
  const categoryId = entry.categoryId ?? suggestCategoryFor({ merchant: entry.merchant, note: entry.note, type, source: 'assistant' })?.categoryId ?? null
  const draft: TransactionDraft = {
    type,
    amount: entry.amount!,
    categoryId,
    accountId: account.id,
    toAccountId: null,
    occurredAt: entry.occurredAt,
    merchant: entry.merchant,
    note: entry.note,
    tags: [],
    paymentMethod: entry.paymentMethod ?? (account.kind === 'credit_card' ? 'credit_card' : account.kind === 'cash' ? 'cash' : 'upi'),
    source: 'assistant',
    status: 'confirmed',
    reimbursable: false,
    receiptPath: null,
    externalRef: null,
  }
  const name = categoryName(categoryId)
  return {
    text: `Here’s the ${type} I’d add. Check it, then confirm.`,
    sections: [
      {
        basis: 'suggestion',
        blocks: [
          {
            type: 'action',
            summary: `Add ${type === 'income' ? 'income of' : 'an expense of'} ${formatMoney(draft.amount)}`,
            details: [draft.merchant.length > 0 ? draft.merchant : 'No merchant', `${name}${entry.categoryReason !== undefined ? ` · ${entry.categoryReason}` : ''}`, `${entry.dateMentioned ? shortDate(draft.occurredAt, now) : 'Today'} · ${account.name}`],
            action: { kind: 'create_transaction', draft, accountName: account.name, categoryName: name },
          },
        ],
      },
    ],
    followUps: ['How much did I spend today?'],
  }
}

function proposeBudget(intent: Extract<Intent, { kind: 'create_budget' }>): Answer {
  if (intent.amount === undefined || intent.amount <= 0) return { text: 'How much should the budget be? Try “Set a budget of 6000 for food”.', sections: [], followUps: [] }
  const period = intent.weekly ? 'weekly' : 'monthly'
  const existing = listBudgets().find((budget) => budget.categoryId === intent.categoryId && budget.period === period)
  const name = intent.categoryId === null ? 'Overall' : categoryName(intent.categoryId)
  const average = intent.categoryId === null ? undefined : categorySpend({ start: addMonths(startOfMonth(Date.now()), -3), end: startOfMonth(Date.now()) - 1 }, [intent.categoryId]).amount / 3
  return {
    text: existing !== undefined ? `You already have a ${period} ${name} budget of ${money(existing.amount)}. Confirm to change it.` : `Here’s the budget I’d create. Confirm to save it.`,
    sections: [
      {
        basis: 'suggestion',
        blocks: [
          {
            type: 'action',
            summary: existing !== undefined ? `Change ${name} from ${money(existing.amount)} to ${money(intent.amount)} ${period}` : `${name} budget of ${money(intent.amount)} ${period}`,
            details: [intent.categoryId === null ? 'Covers all expenses' : `Covers ${name}`, 'Warns you at 80%', ...(average !== undefined && average > 0 && !intent.weekly ? [`You’ve averaged ${money(average)} a month here over the last 3 months`] : [])],
            action: { kind: 'create_budget', input: { name: existing?.name ?? name, categoryId: intent.categoryId, amount: intent.amount, period, startDate: null, endDate: null, alertAt: existing?.alertAt ?? 0.8 }, replacing: existing },
          },
        ],
      },
    ],
    followUps: ['How are my budgets doing?'],
  }
}

function proposeCategorize(intent: Extract<Intent, { kind: 'categorize' }>): Answer {
  const matches = findTransactionsSync({ search: intent.merchant, types: ['expense', 'income'] }).filter((item) => item.categoryId !== intent.categoryId)
  const name = categoryName(intent.categoryId)
  if (matches.length === 0) return { text: `No transactions matching “${intent.merchant}” need moving to ${name}.`, sections: [], followUps: [`Find ${intent.merchant}`] }
  const from = [...new Set(matches.map((item) => categoryName(item.categoryId)))]
  return {
    text: `${plural(matches.length, 'transaction')} match “${intent.merchant}”. Confirm to move them to ${name}.`,
    sections: [
      {
        basis: 'suggestion',
        blocks: [
          { type: 'transactions', items: matches.slice(0, 4) },
          {
            type: 'action',
            summary: `Move ${plural(matches.length, 'transaction')} to ${name}`,
            details: [`Currently in ${from.slice(0, 3).join(', ')}${from.length > 3 ? '…' : ''}`, `New “${matches[0]!.merchant || intent.merchant}” entries will be filed under ${name} too`],
            action: { kind: 'categorize', ids: matches.map((item) => item.id), previous: matches.map((item) => ({ id: item.id, categoryId: item.categoryId })), merchant: matches[0]!.merchant || intent.merchant, categoryId: intent.categoryId },
          },
        ],
      },
    ],
    followUps: [],
  }
}

function unknown(): Answer {
  return {
    text: 'I didn’t understand that. I can answer questions about your spending, income, categories, merchants, budgets, subscriptions and savings, and make changes after you confirm.',
    sections: [],
    followUps: ['How much did I spend this month?', 'Which subscriptions are recurring?', 'help'],
  }
}

export function answer(intent: Intent, now = Date.now()): Answer {
  switch (intent.kind) {
    case 'help':
      return help()
    case 'spend':
      return spend(intent, now)
    case 'income':
      return income(intent.period, now)
    case 'breakdown':
      return breakdown(intent.period, now)
    case 'compare':
      return compare(intent, now)
    case 'top_transactions':
      return topTransactions(intent, now)
    case 'top_merchants':
      return merchantsAnswer(intent.period, now)
    case 'subscriptions':
      return subscriptions(now)
    case 'savings':
      return savings(now)
    case 'budget_review':
      return budgetReview(now)
    case 'unusual':
      return unusual(now)
    case 'balance':
      return balance()
    case 'summary':
      return summary(intent.period, now)
    case 'find':
      return find(intent, now)
    case 'duplicates':
      return duplicates(now)
    case 'create_transaction':
      return proposeTransaction(intent.text, now)
    case 'create_budget':
      return proposeBudget(intent)
    case 'categorize':
      return proposeCategorize(intent)
    case 'unknown':
      return unknown()
  }
}

export function categoriesForParsing() {
  return listCategories().map(({ id, name, kind }) => ({ id, name, kind }))
}

// Actions --------------------------------------------------------------------------------------------

/** Carries out a confirmed action. Returns a message and a way to reverse it. */
export function performAction(action: AssistantAction): { message: string; undo: () => void } {
  switch (action.kind) {
    case 'create_transaction': {
      const created = createTransaction(action.draft)
      return { message: `Added ${formatMoney(created.amount)}${created.merchant.length > 0 ? ` · ${created.merchant}` : ''}`, undo: () => void deleteTransactions([created.id]) }
    }
    case 'create_budget': {
      const previous = action.replacing
      const saved = saveBudget({ ...action.input, id: previous?.id })
      return {
        message: previous !== undefined ? `${saved.name} budget changed to ${money(saved.amount)}` : `${saved.name} budget created`,
        undo: () => {
          if (previous !== undefined) saveBudget(previous)
          else deleteBudget(saved.id)
        },
      }
    }
    case 'categorize': {
      bulkUpdate(action.ids, { categoryId: action.categoryId })
      learnCategory(action.merchant, action.categoryId)
      return {
        message: `Moved ${plural(action.ids.length, 'transaction')} to ${categoryName(action.categoryId)}`,
        undo: () => {
          const byCategory = new Map<string | null, string[]>()
          for (const item of action.previous) byCategory.set(item.categoryId, [...(byCategory.get(item.categoryId) ?? []), item.id])
          for (const [categoryId, ids] of byCategory) if (categoryId !== null) bulkUpdate(ids, { categoryId })
          forgetCategoryRule(merchantKey(action.merchant))
        },
      }
    }
  }
}
