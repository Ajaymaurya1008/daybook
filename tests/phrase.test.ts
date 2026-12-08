import { describe, expect, test } from 'bun:test'
import { parsePhrase, wordsToDigits } from '../src/domain/phrase'

// Saturday 5 December 2026, 14:30.
const now = new Date(2026, 11, 5, 14, 30).getTime()

function entry(text: string, accounts: { id: string; name: string }[] = []) {
  const result = parsePhrase(text, now, accounts)
  if (result.kind !== 'entry') throw new Error(`Expected an entry, got ${result.kind}`)
  return result.entry
}

describe('spoken phrases', () => {
  test('number words become digits', () => {
    expect(wordsToDigits('two thousand five hundred')).toBe('2500')
    expect(wordsToDigits('spent a hundred and fifty on chai')).toBe('spent 150 on chai')
    expect(wordsToDigits('one lakh twenty thousand')).toBe('120000')
  })

  test('I spent 250 rupees on lunch', () => {
    const value = entry('I spent 250 rupees on lunch.')
    expect(value).toMatchObject({ type: 'expense', amount: 25000, merchant: 'Lunch', categoryId: 'food', dateMentioned: false })
  })

  test('Paid 1200 for electricity yesterday', () => {
    const value = entry('Paid 1200 for electricity yesterday.')
    expect(value).toMatchObject({ type: 'expense', amount: 120000, merchant: 'Electricity', categoryId: 'bills', dateMentioned: true })
    expect(new Date(value.occurredAt).getDate()).toBe(4)
  })

  test('I received 15,000 from Rahul', () => {
    const value = entry('I received 15,000 from Rahul.')
    expect(value).toMatchObject({ type: 'income', amount: 1500000, merchant: 'Rahul' })
  })

  test('Add 500 rupees for groceries using UPI', () => {
    const value = entry('Add 500 rupees for groceries using UPI.')
    expect(value).toMatchObject({ type: 'expense', amount: 50000, merchant: 'Groceries', categoryId: 'groceries', paymentMethod: 'upi' })
  })

  test('merchant, weekday and account', () => {
    const value = entry('paid ₹1.2k at Starbucks last friday with my HDFC card', [{ id: 'acc-hdfc', name: 'HDFC' }])
    expect(value).toMatchObject({ amount: 120000, merchant: 'Starbucks', categoryId: 'food', accountId: 'acc-hdfc' })
    expect(new Date(value.occurredAt).getDay()).toBe(5)
    expect(new Date(value.occurredAt).getDate()).toBe(4)
  })

  test('questions go to the assistant', () => {
    expect(parsePhrase('How much did I spend on food this month?', now).kind).toBe('question')
    expect(parsePhrase('hello there', now).kind).toBe('unknown')
  })
})
