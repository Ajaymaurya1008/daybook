import { describe, expect, test } from 'bun:test'
import { accountForSms, isLikelyFinancialSender, parseBankSms } from '../src/domain/sms'
import type { Account } from '../src/domain/types'

const received = new Date(2026, 11, 5, 14, 32).getTime()

function parse(sender: string, body: string) {
  const result = parseBankSms(sender, body, received)
  if (!result.ok) throw new Error(`Expected a transaction, got: ${result.reason}`)
  return result.value
}

describe('bank SMS parsing', () => {
  test('HDFC UPI debit', () => {
    const value = parse('VM-HDFCBK', 'Sent Rs.450.00\nFrom HDFC Bank A/C *1234\nTo SWIGGY\nOn 05/12/26\nRef 412345678901\nNot You?\nCall 18002586161/SMS BLOCK UPI to 7308080808')
    expect(value).toMatchObject({ direction: 'debit', amount: 45000, merchant: 'Swiggy', bank: 'HDFC Bank', accountLast4: '1234', reference: '412345678901', paymentMethod: 'upi', status: 'completed' })
    expect(value.occurredAt).toBe(received)
  })

  test('ICICI debit with merchant credited', () => {
    const value = parse('AD-ICICIB', 'ICICI Bank Acct XX123 debited for Rs 1,240.00 on 03-Dec-26; DMART credited. UPI:433712345678. Call 18002662 for dispute. SMS BLOCK 123 to 9215676766.')
    expect(value).toMatchObject({ direction: 'debit', amount: 124000, merchant: 'Dmart', accountLast4: '123', reference: '433712345678' })
    expect(new Date(value.occurredAt).getDate()).toBe(3)
  })

  test('salary credit with balance', () => {
    const value = parse('JD-SBIINB', 'Your A/c XX5678 is credited with INR 85,000.00 on 01-Dec-26 by NEFT from ACME CORP. Avl Bal INR 1,23,456.00')
    expect(value).toMatchObject({ direction: 'credit', amount: 8500000, merchant: 'Acme Corp', bank: 'SBI', paymentMethod: 'bank_transfer', balance: 12345600 })
  })

  test('credit card spend', () => {
    const value = parse('VK-SBICRD', 'Rs 2,499.00 spent on your SBI Credit Card ending 4321 at AMAZON on 02/12/26. Trxn. not done by you? Report at https://sbicard.com/Dispute')
    expect(value).toMatchObject({ direction: 'debit', amount: 249900, merchant: 'Amazon', paymentMethod: 'credit_card', accountLast4: '4321' })
  })

  test('VPA becomes a readable merchant', () => {
    const value = parse('BP-AXISBK', 'INR 320.00 debited from A/c no. XX9012 on 05-12-2026 to VPA blinkit.payu@hdfcbank UPI Ref no 612345678901')
    expect(value.merchant).toBe('Blinkit Payu')
    expect(value.bank).toBe('Axis Bank')
  })

  test('refunds are money in', () => {
    const value = parse('VM-HDFCBK', 'Refund of Rs.199.00 from FLIPKART has been credited to your HDFC Bank Card x4321 on 04-12-26.')
    expect(value).toMatchObject({ direction: 'credit', status: 'refund', amount: 19900 })
  })

  test('failed transactions are flagged', () => {
    const value = parse('AD-KOTAKB', 'Your transaction of Rs 500.00 at ZOMATO using Kotak Debit Card XX1111 has been declined due to insufficient balance.')
    expect(value.status).toBe('failed')
  })

  test('ATM withdrawals are recognised', () => {
    const value = parse('VM-HDFCBK', 'Rs.5000 withdrawn at ATM HDFC0001 from A/c XX1234 on 05-Dec-26. Avl bal: Rs.40,000.00')
    expect(value).toMatchObject({ atmWithdrawal: true, merchant: 'ATM withdrawal', amount: 500000 })
  })

  test('rejects OTPs, promotions and reminders', () => {
    const reasons = [
      parseBankSms('VM-HDFCBK', '123456 is the OTP for your txn of Rs 2,000.00 at AMAZON. Do not share it with anyone.', received),
      parseBankSms('AD-ICICIB', 'Congratulations! You are pre-approved for a personal loan of Rs 5,00,000. Apply now.', received),
      parseBankSms('VM-AIRTEL', 'Your bill of Rs 599 is due on 10-12-26. Pay now to avoid late fee.', received),
      parseBankSms('VM-HDFCBK', 'Dear customer, your statement is ready.', received),
    ]
    expect(reasons.map((result) => result.ok)).toEqual([false, false, false, false])
  })

  test('recognises business sender IDs', () => {
    expect(isLikelyFinancialSender('VM-HDFCBK')).toBe(true)
    expect(isLikelyFinancialSender('JD-SBIUPI-S')).toBe(true)
    expect(isLikelyFinancialSender('+919876543210')).toBe(false)
  })
})

describe('account for an SMS', () => {
  const account = (id: string, kind: Account['kind'], institution: string, last4 = ''): Account => ({ id, name: `${institution} ${kind}`, kind, institution, last4, openingBalance: 0, hue: 'blue', isSample: false, archived: false, createdAt: 0 })
  const accounts = [account('cash', 'cash', ''), account('hdfc', 'bank', 'HDFC Bank', '4821'), account('icici', 'bank', 'ICICI Bank'), account('icici-card', 'credit_card', 'ICICI Bank', '7788')]

  test('matches the account number first', () => {
    expect(accountForSms(parse('VM-HDFCBK', 'Sent Rs.450.00\nFrom HDFC Bank A/C *4821\nTo SWIGGY\nOn 05/12/26\nRef 412345678901'), accounts)?.id).toBe('hdfc')
  })

  test('falls back to an account of the same kind at the same bank', () => {
    const sms = parse('JM-ICICIT', 'ICICI Bank Acct XX903 credited with Rs 5,000.00 on 08-Dec-26; UPI:634598123456 from RAHUL S. Call 18002662 for dispute.')
    expect(accountForSms(sms, accounts)?.id).toBe('icici')
  })

  test('never moves a bank alert onto a card at the same bank', () => {
    const sms = parse('JM-ICICIT', 'ICICI Bank Acct XX903 credited with Rs 5,000.00 on 08-Dec-26; UPI:634598123456 from RAHUL S.')
    expect(accountForSms(sms, accounts.filter((item) => item.id !== 'icici'))?.id).toBe('hdfc')
  })
})
