import { describe, expect, test } from 'bun:test'
import { amountsIn, parseBill } from '../src/domain/bill'

describe('bill extraction', () => {
  test('restaurant bill with CGST and SGST', () => {
    const fields = parseBill([
      'TRUFFLES CAFE',
      'St Marks Road, Bengaluru 560001',
      'GSTIN: 29ABCDE1234F1Z5',
      'Tax Invoice',
      'Bill No: TC/2026/04512   Date: 05/12/2026',
      'Chicken Burger   2 x 245.00   490.00',
      'Cold Coffee   1   180.00',
      'Sub Total   670.00',
      'CGST @2.5%   16.75',
      'SGST @2.5%   16.75',
      'Round Off   -0.50',
      'Grand Total   ₹703.00',
      'Thank you! Visit again',
    ])
    expect(fields.merchant).toBe('Truffles Cafe')
    expect(fields.total).toBe(70300)
    expect(fields.tax).toBe(3350)
    expect(fields.gstin).toBe('29ABCDE1234F1Z5')
    expect(fields.invoiceNumber).toBe('TC/2026/04512')
    expect(new Date(fields.billDate!).getDate()).toBe(5)
    expect(fields.lineItems.map((item) => [item.description, item.amount])).toEqual([
      ['Chicken Burger', 49000],
      ['Cold Coffee', 18000],
    ])
  })

  test('utility bill with due date and amount on the next line', () => {
    const fields = parseBill([
      'BESCOM',
      'Electricity Bill',
      'Bill Date 01-Dec-2026',
      'Due Date 15-Dec-2026',
      'Net Amount Payable',
      'Rs. 1,842.00',
    ])
    expect(fields.total).toBe(184200)
    expect(new Date(fields.dueDate!).getDate()).toBe(15)
    expect(new Date(fields.billDate!).getDate()).toBe(1)
  })

  test('falls back to the largest amount and says so', () => {
    const fields = parseBill(['Corner Store', 'Milk 56.00', 'Bread 45.00', '101.00'])
    expect(fields.total).toBe(10100)
    expect(fields.totalReason).toContain('Largest amount')
  })

  test('ignores dates, phone numbers and percentages as amounts', () => {
    expect(amountsIn('Ph: 9876543210  05/12/2026  GST 18%')).toEqual([])
    expect(amountsIn('Total Rs 1,23,456.50')).toEqual([123456.5])
  })

  test('copes with merged OCR rows and underscores (simulator Vision output)', () => {
    const fields = parseBill([
      'BOMBAY BRASSERIE   LinkistIN: 27 ABB524C2s',
      'Mumbai',
      'Bill No: BB-20481   Date: 06/12/2026',
      'aneer Tikkı   320.00',
      'al Makhan   280.00',
      'Garlic Naan   121   140.00',
      'Cold Coffee   180.00',
      'Sub_Total   920.00',
      'CGST 2.5%',
      'SGST 2.5%',
      'Grand Total   966.00',
      'Thank you! Visit again',
    ])
    expect(fields.merchant).toBe('Bombay Brasserie')
    expect(fields.total).toBe(96600)
    expect(fields.invoiceNumber).toBe('BB-20481')
    expect(fields.lineItems.map((item) => item.amount)).toEqual([32000, 28000, 14000, 18000])
  })
})
