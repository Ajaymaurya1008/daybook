import { describe, expect, test } from 'bun:test'
import { pairOwnTransfers, type Movement } from '../src/domain/transfers'

const day = 24 * 3600 * 1000

describe('own-account transfers', () => {
  test('pairs a card bill payment with the card credit', () => {
    const movements: Movement[] = [
      { accountId: 'savings', direction: 'debit', amount: 1254000, at: 10 * day },
      { accountId: 'savings', direction: 'debit', amount: 45000, at: 10 * day },
      { accountId: 'card', direction: 'credit', amount: 1254000, at: 11 * day },
    ]
    expect(pairOwnTransfers(movements)).toEqual([[0, 2]])
  })

  test('ignores same-account movements, other amounts and distant dates', () => {
    const movements: Movement[] = [
      { accountId: 'a', direction: 'debit', amount: 5000, at: 0 },
      { accountId: 'a', direction: 'credit', amount: 5000, at: 0 },
      { accountId: 'b', direction: 'credit', amount: 5001, at: 0 },
      { accountId: 'b', direction: 'credit', amount: 5000, at: 9 * day },
    ]
    expect(pairOwnTransfers(movements)).toEqual([])
  })

  test('uses each credit once and prefers the closest', () => {
    const movements: Movement[] = [
      { accountId: 'a', direction: 'debit', amount: 100, at: 0 },
      { accountId: 'a', direction: 'debit', amount: 100, at: 2 * day },
      { accountId: 'b', direction: 'credit', amount: 100, at: 2 * day },
      { accountId: 'b', direction: 'credit', amount: 100, at: 0 },
    ]
    expect(pairOwnTransfers(movements)).toEqual([
      [0, 3],
      [1, 2],
    ])
  })
})
