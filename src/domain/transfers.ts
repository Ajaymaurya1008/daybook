import type { Paise } from './money'

export interface Movement {
  accountId: string
  direction: 'debit' | 'credit'
  amount: Paise
  at: number
}

/**
 * Finds money that left one of the user's accounts and arrived in another: the same amount,
 * opposite directions, different accounts, within `windowMs`. Each movement is used at most once
 * and the closest-in-time candidate wins. Returns index pairs [debit, credit].
 */
export function pairOwnTransfers(movements: Movement[], windowMs = 3 * 24 * 3600 * 1000): [number, number][] {
  const pairs: [number, number][] = []
  const used = new Set<number>()
  const debits = movements.map((item, index) => ({ item, index })).filter(({ item }) => item.direction === 'debit').sort((a, b) => a.item.at - b.item.at)
  for (const debit of debits) {
    let best: { index: number; gap: number } | undefined
    movements.forEach((candidate, index) => {
      if (used.has(index) || candidate.direction !== 'credit' || candidate.accountId === debit.item.accountId || candidate.amount !== debit.item.amount) return
      const gap = Math.abs(candidate.at - debit.item.at)
      if (gap > windowMs) return
      if (best === undefined || gap < best.gap) best = { index, gap }
    })
    if (best !== undefined) {
      used.add(best.index)
      used.add(debit.index)
      pairs.push([debit.index, best.index])
    }
  }
  return pairs
}
