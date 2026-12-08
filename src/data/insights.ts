import { comparisonRange, DAY, shortDate, type DateRange } from '../domain/dates'
import { formatMoney, percent, type Paise } from '../domain/money'
import { monthlyEquivalent } from '../domain/types'
import type { IconName } from '../ui/icons'
import { categoryBreakdown, rangeMetrics } from './analytics'
import { query } from './db'
import { budgetProgress, getCategory, listRecurring } from './entities'

export interface Insight {
  id: string
  icon: IconName
  tone: 'positive' | 'negative' | 'warning' | 'info' | 'accent'
  title: string
  detail: string
  /** Category to drill into, when the insight is about one. */
  categoryId?: string
  transactionId?: string
}

/**
 * Plain observations computed from the ledger with ordinary arithmetic. No model is involved, so
 * every number can be traced back to transactions. Thresholds keep tiny changes out of the list.
 */
export function generateInsights(range: DateRange, now = Date.now()): Insight[] {
  const insights: Insight[] = []
  const { current, previous, phrase } = comparisonRange(range, now)

  // Category movement against the comparison window.
  const before = new Map(categoryBreakdown(previous).map((item) => [item.categoryId, item.amount]))
  const changes = categoryBreakdown(current)
    .map((item) => ({ ...item, before: before.get(item.categoryId) ?? 0 }))
    .filter((item) => item.before > 0)
    .map((item) => ({ ...item, change: (item.amount - item.before) / item.before, delta: item.amount - item.before }))
  const rise = changes.filter((item) => item.change > 0.2 && item.delta >= 50000).sort((a, b) => b.delta - a.delta)[0]
  if (rise !== undefined) {
    insights.push({
      id: `rise-${rise.categoryId}`,
      icon: 'trending-up',
      tone: 'negative',
      title: `${getCategory(rise.categoryId)?.name ?? 'A category'} is up ${percent(rise.change)}`,
      detail: `${formatMoney(rise.amount, { decimals: 'never' })} so far, against ${formatMoney(rise.before, { decimals: 'never' })} ${phrase}.`,
      categoryId: rise.categoryId,
    })
  }
  const drop = changes.filter((item) => item.change < -0.2 && -item.delta >= 50000).sort((a, b) => a.delta - b.delta)[0]
  if (drop !== undefined) {
    insights.push({
      id: `drop-${drop.categoryId}`,
      icon: 'trending-down',
      tone: 'positive',
      title: `${getCategory(drop.categoryId)?.name ?? 'A category'} is down ${percent(-drop.change)}`,
      detail: `${formatMoney(-drop.delta, { decimals: 'never' })} less than ${phrase}.`,
      categoryId: drop.categoryId,
    })
  }

  // Savings.
  const metrics = rangeMetrics(current)
  if (metrics.savingsRate !== undefined) {
    const kept = metrics.savingsRate
    insights.push({
      id: 'savings',
      icon: 'piggy-bank',
      tone: kept >= 0.2 ? 'positive' : kept >= 0 ? 'warning' : 'negative',
      title: kept >= 0 ? `You kept ${percent(kept)} of your income` : `You spent ${formatMoney(-metrics.net, { decimals: 'never' })} more than you earned`,
      detail: kept >= 0.2 ? `${formatMoney(metrics.net, { decimals: 'never' })} saved in this period. A 20% rate or better is a healthy target.` : 'Income in this period did not cover spending. Check the largest categories below.',
    })
  }

  // Weekend versus weekday pace.
  const rows = query<{ occurred_at: number; amount: number }>("SELECT occurred_at, amount FROM transactions WHERE type = 'expense' AND status = 'confirmed' AND occurred_at BETWEEN ? AND ?", [current.start, current.end])
  let weekend = 0
  let weekday = 0
  let weekendDays = 0
  let weekdayDays = 0
  for (let day = current.start; day <= current.end; day += DAY) {
    const dow = new Date(day).getDay()
    if (dow === 0 || dow === 6) weekendDays++
    else weekdayDays++
  }
  for (const row of rows) {
    const dow = new Date(row.occurred_at).getDay()
    if (dow === 0 || dow === 6) weekend += row.amount
    else weekday += row.amount
  }
  if (weekendDays >= 2 && weekdayDays >= 5 && weekday > 0) {
    const ratio = weekend / weekendDays / (weekday / weekdayDays)
    if (ratio >= 1.3) {
      insights.push({ id: 'weekend', icon: 'calendar-days', tone: 'info', title: `Weekends cost ${ratio.toFixed(1)}× more per day`, detail: `${formatMoney(Math.round(weekend / weekendDays), { decimals: 'never' })} a weekend day against ${formatMoney(Math.round(weekday / weekdayDays), { decimals: 'never' })} on weekdays.` })
    }
  }

  // Largest expense.
  if (metrics.largest !== undefined && metrics.expense > 0) {
    const share = metrics.largest.amount / metrics.expense
    insights.push({
      id: 'largest',
      icon: 'receipt',
      tone: 'accent',
      title: `Largest: ${metrics.largest.merchant.length > 0 ? metrics.largest.merchant : (getCategory(metrics.largest.categoryId)?.name ?? 'an expense')}`,
      detail: `${formatMoney(metrics.largest.amount, { decimals: 'never' })} on ${shortDate(metrics.largest.occurredAt)}, ${percent(share)} of spending in this period.`,
      transactionId: metrics.largest.id,
    })
  }

  // Budgets on pace to overspend.
  const atRisk = budgetProgress(now)
    .filter((item) => item.projected > item.budget.amount && item.spent <= item.budget.amount)
    .sort((a, b) => b.projected - b.budget.amount - (a.projected - a.budget.amount))[0]
  if (atRisk !== undefined) {
    insights.push({
      id: `budget-${atRisk.budget.id}`,
      icon: 'target',
      tone: 'warning',
      title: `${atRisk.budget.name} may run over`,
      detail: `At this pace you will spend about ${formatMoney(atRisk.projected, { decimals: 'never' })} against ${formatMoney(atRisk.budget.amount, { decimals: 'never' })}.`,
      categoryId: atRisk.budget.categoryId ?? undefined,
    })
  }

  // Subscriptions.
  const subscriptions = listRecurring(['active']).filter((item) => item.isSubscription)
  if (subscriptions.length > 0) {
    const monthly: Paise = subscriptions.reduce((sum, item) => sum + monthlyEquivalent(item.amount, item.cadence), 0)
    insights.push({ id: 'subscriptions', icon: 'repeat', tone: 'info', title: `${formatMoney(monthly, { decimals: 'never' })} a month on subscriptions`, detail: `${subscriptions.length} active, about ${formatMoney(monthly * 12, { decimals: 'never' })} a year.` })
  }

  return insights
}
