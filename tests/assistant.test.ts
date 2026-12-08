import { describe, expect, test } from 'bun:test'
import { findCategories, findPeriod, parseIntent, type Intent } from '../src/assistant/intent'
import { defaultCategories } from '../src/domain/categories'

// Tuesday 8 December 2026, 14:30.
const now = new Date(2026, 11, 8, 14, 30).getTime()
const context = { now, categories: defaultCategories.map(({ id, name, kind }) => ({ id, name, kind })) }
const parse = (text: string): Intent => parseIntent(text, context)
const day = (y: number, m: number, d: number) => new Date(y, m, d).getTime()

describe('assistant intents', () => {
  test('spec example questions map to the right request', () => {
    expect(parse('How much did I spend this month?')).toMatchObject({ kind: 'spend', categoryIds: [], period: { label: 'this month' } })
    expect(parse('Where did most of my money go?').kind).toBe('breakdown')
    expect(parse('How much did I spend eating outside?')).toMatchObject({ kind: 'spend', categoryIds: ['food'] })
    expect(parse('Compare my spending with last month')).toMatchObject({ kind: 'compare', categoryIds: [] })
    expect(parse('Which subscriptions are recurring?').kind).toBe('subscriptions')
    expect(parse('How much can I save this month?').kind).toBe('savings')
    expect(parse('Show my biggest transactions').kind).toBe('top_transactions')
    expect(parse('Did my grocery expenses increase?')).toMatchObject({ kind: 'compare', categoryIds: ['groceries'] })
    expect(parse('How much did I spend on travel this year?')).toMatchObject({ kind: 'spend', categoryIds: ['travel'], period: { label: 'this year' } })
  })

  test('other analysis requests', () => {
    expect(parse('Anything unusual?').kind).toBe('unusual')
    expect(parse('Any duplicate entries?').kind).toBe('duplicates')
    expect(parse('Suggest budget changes').kind).toBe('budget_review')
    expect(parse('How are my budgets doing?').kind).toBe('budget_review')
    expect(parse('Give me a report for last month')).toMatchObject({ kind: 'summary', period: { label: 'last month' } })
    expect(parse("What's my net worth").kind).toBe('balance')
    expect(parse('How much did I earn in October?')).toMatchObject({ kind: 'income', period: { label: 'in October' } })
    expect(parse('Which merchants do I spend most at?').kind).toBe('top_merchants')
    expect(parse('help').kind).toBe('help')
  })

  test('merchants and searches', () => {
    expect(parse('How much did I spend at Croma last month?')).toMatchObject({ kind: 'spend', categoryIds: [], merchant: 'croma' })
    expect(parse('Find Uber rides')).toMatchObject({ kind: 'find', search: 'uber rides' })
    expect(parse('groceries last month')).toMatchObject({ kind: 'spend', categoryIds: ['groceries'], period: { label: 'last month' } })
  })

  test('actions that change records', () => {
    expect(parse('Spent 450 on lunch at Truffles')).toMatchObject({ kind: 'create_transaction' })
    expect(parse('Set a budget of 6000 for food')).toMatchObject({ kind: 'create_budget', amount: 600000, categoryId: 'food', weekly: false })
    expect(parse('create a weekly budget of 2k for fuel')).toMatchObject({ kind: 'create_budget', amount: 200000, categoryId: 'fuel', weekly: true })
    expect(parse('Set a monthly budget of 50,000')).toMatchObject({ kind: 'create_budget', categoryId: null })
    expect(parse('Categorise Blue Tokai as food')).toMatchObject({ kind: 'categorize', merchant: 'blue tokai', categoryId: 'food' })
    expect(parse('move all Rapido payments to transport')).toMatchObject({ kind: 'categorize', merchant: 'rapido', categoryId: 'transport' })
  })

  test('nonsense is not guessed at', () => {
    expect(parse('what is the meaning of life').kind).toBe('unknown')
  })
})

describe('periods and categories', () => {
  test('relative periods', () => {
    expect(findPeriod('last month', now)?.range).toEqual({ start: day(2026, 10, 1), end: day(2026, 11, 1) - 1 })
    expect(findPeriod('yesterday', now)?.range.start).toBe(day(2026, 11, 7))
    expect(findPeriod('in the last 7 days', now)?.range.start).toBe(day(2026, 11, 2))
    expect(findPeriod('last year', now)?.range).toEqual({ start: day(2025, 0, 1), end: day(2026, 0, 1) - 1 })
  })

  test('month names', () => {
    expect(findPeriod('in october', now)?.range.start).toBe(day(2026, 9, 1))
    expect(findPeriod('spent in march 2025', now)?.label).toBe('in March 2025')
    expect(findPeriod('may i see my food spending', now)).toBeUndefined()
    expect(findPeriod('during may', now)?.range.start).toBe(day(2026, 4, 1))
  })

  test('everyday words find categories', () => {
    const cats = context.categories
    expect(findCategories('eating out', cats)).toEqual(['food'])
    expect(findCategories('petrol and cabs', cats).sort()).toEqual(['fuel', 'transport'])
    expect(findCategories('personal care', cats)).toEqual(['personal_care'])
  })
})
