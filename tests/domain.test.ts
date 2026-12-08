import { describe, expect, test } from 'bun:test'
import { merchantKey, suggestCategory, type CategoryHistory } from '../src/domain/categorize'
import { parseAmount, toPaise } from '../src/domain/money'
import { detectRecurrences } from '../src/domain/recurrence'

const DAY = 24 * 3600 * 1000

describe('money', () => {
  test('parses Indian amount shorthands into paise', () => {
    expect(parseAmount('1,250.5')).toBe(125050)
    expect(parseAmount('₹ 1.2k')).toBe(120000)
    expect(parseAmount('2 lakh')).toBe(20000000)
    expect(parseAmount('1.5cr')).toBe(1500000000)
    expect(parseAmount('Rs. 99')).toBe(9900)
    expect(parseAmount('abc')).toBeUndefined()
    expect(parseAmount('')).toBeUndefined()
  })

  test('avoids floating point drift', () => {
    expect(toPaise(0.1 + 0.2)).toBe(30)
    expect(toPaise(19.99)).toBe(1999)
  })
})

describe('categorize', () => {
  test('normalises merchant names', () => {
    expect(merchantKey('SWIGGY*ORDER 88123')).toBe('swiggy')
    expect(merchantKey('Swiggy')).toBe('swiggy')
    expect(merchantKey('Reliance Retail Pvt Ltd')).toBe('reliance')
  })

  test('prefers a learned rule over history and keywords', () => {
    const history: CategoryHistory = {
      learnedRule: (key) => (key === 'swiggy' ? 'groceries' : undefined),
      mostFrequent: () => ({ categoryId: 'food', share: 1, count: 10 }),
    }
    expect(suggestCategory({ merchant: 'Swiggy', type: 'expense' }, history)?.categoryId).toBe('groceries')
  })

  test('uses history before keywords when it is consistent', () => {
    const history: CategoryHistory = { learnedRule: () => undefined, mostFrequent: () => ({ categoryId: 'shopping', share: 0.8, count: 4 }) }
    expect(suggestCategory({ merchant: 'Zomato', type: 'expense' }, history)?.categoryId).toBe('shopping')
    const weak: CategoryHistory = { learnedRule: () => undefined, mostFrequent: () => ({ categoryId: 'shopping', share: 0.4, count: 4 }) }
    expect(suggestCategory({ merchant: 'Zomato', type: 'expense' }, weak)?.categoryId).toBe('food')
  })

  test('falls back to keywords in the note and never categorises transfers', () => {
    expect(suggestCategory({ merchant: 'Ramesh', note: 'petrol', type: 'expense' })?.categoryId).toBe('fuel')
    expect(suggestCategory({ merchant: 'Uber', type: 'transfer' })).toBeUndefined()
    expect(suggestCategory({ merchant: 'Unknown shop', type: 'expense' })).toBeUndefined()
  })
})

describe('recurrence', () => {
  const now = new Date(2026, 11, 8, 12).getTime()
  const payment = (merchant: string, daysAgo: number, amount: number) => ({ merchantKey: merchantKey(merchant), merchant, categoryId: null, accountId: 'a', amount, occurredAt: now - daysAgo * DAY })

  test('finds a monthly subscription with a steady amount', () => {
    const payments = [0, 30, 61, 91, 122].map((days) => payment('Netflix', days + 3, 64900))
    const [found] = detectRecurrences(payments, now)
    expect(found?.cadence).toBe('monthly')
    expect(found?.occurrences).toBe(5)
  })

  test('ignores frequent shopping with varying amounts', () => {
    const payments = Array.from({ length: 20 }, (_, index) => payment('Swiggy', index * 4, 20000 + index * 7919))
    expect(detectRecurrences(payments, now)).toEqual([])
  })

  test('ignores a pattern that stopped long ago', () => {
    const payments = [0, 30, 60, 90].map((days) => payment('Gym', days + 200, 150000))
    expect(detectRecurrences(payments, now)).toEqual([])
  })
})
