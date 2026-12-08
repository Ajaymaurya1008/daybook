import type { Paise } from './money'

export interface UnusualVerdict {
  unusual: boolean
  /** The typical amount the expense was compared with. */
  typical: Paise
  /** How many times the typical amount this expense is. */
  multiple: number
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2
}

/**
 * Whether an expense is far larger than the user's usual spending in the same category.
 * Needs at least five earlier expenses to judge, ignores amounts under ₹1,000 and requires the
 * expense to be three times the median and above everything but the very largest past amounts.
 */
export function judgeExpense(amount: Paise, history: Paise[], minimum: Paise = 100000): UnusualVerdict {
  if (history.length < 5) return { unusual: false, typical: 0, multiple: 0 }
  const typical = median(history)
  const sorted = [...history].sort((a, b) => a - b)
  const p90 = sorted[Math.floor(sorted.length * 0.9)]!
  const multiple = typical > 0 ? amount / typical : 0
  return { unusual: amount >= minimum && multiple >= 3 && amount > p90 * 1.2, typical, multiple }
}
