import type { TransactionFilter } from '../data/transactions'
import { createStore } from './store'

/** The Activity tab's filter. Shared so the Filters sheet, Home and Insights drill-downs can set it. */
export const activityFilter = createStore<TransactionFilter>({ sort: 'newest' })

export function countActiveFilters(filter: TransactionFilter): number {
  let count = 0
  if (filter.types !== undefined && filter.types.length > 0) count++
  if (filter.categoryIds !== undefined && filter.categoryIds.length > 0) count++
  if (filter.accountIds !== undefined && filter.accountIds.length > 0) count++
  if (filter.paymentMethods !== undefined && filter.paymentMethods.length > 0) count++
  if (filter.from !== undefined || filter.to !== undefined) count++
  if (filter.minAmount !== undefined || filter.maxAmount !== undefined) count++
  if (filter.status !== undefined) count++
  if (filter.reimbursableOnly === true) count++
  if (filter.merchantKey !== undefined) count++
  return count
}
