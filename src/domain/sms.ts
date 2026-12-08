import { parseStatementDate } from '../lib/csv'
import { toPaise, type Paise } from './money'
import type { Account, PaymentMethod } from './types'

/**
 * Parses Indian bank, card, wallet and UPI alert SMS on the device. Nothing here touches the
 * network. The parser is deliberately conservative: a message must carry an amount and a clear
 * debit or credit verb, and OTPs, promotions and reminders are rejected, so it would rather miss a
 * transaction than invent one. Every result is shown to the user for confirmation before it counts.
 */

export type SmsStatus = 'completed' | 'failed' | 'refund'

export interface ParsedSms {
  direction: 'debit' | 'credit'
  status: SmsStatus
  amount: Paise
  merchant: string
  occurredAt: number
  paymentMethod: PaymentMethod
  /** Bank or issuer name, when the sender ID or text names one. */
  bank: string
  /** Last digits of the account or card, when present. */
  accountLast4: string
  /** UPI reference, UTR or other transaction ID, for duplicate detection. */
  reference: string
  /** Balance after the transaction, when the bank includes it. */
  balance?: Paise
  /** Cash withdrawn at an ATM: a move between the user's own money, not spending. */
  atmWithdrawal: boolean
}

export type SmsParseResult = { ok: true; value: ParsedSms } | { ok: false; reason: string }

/** Sender ID suffixes (the part after "VM-", "AD-" and so on) of common Indian issuers. */
const senders: [RegExp, string][] = [
  [/HDFC/, 'HDFC Bank'],
  [/ICICI/, 'ICICI Bank'],
  [/^SBI|SBIN|SBICRD|SBIUPI|CBSSBI|ATMSBI/, 'SBI'],
  [/AXIS/, 'Axis Bank'],
  [/KOTAK/, 'Kotak Mahindra Bank'],
  [/YESB/, 'Yes Bank'],
  [/IDFC/, 'IDFC First Bank'],
  [/INDUS/, 'IndusInd Bank'],
  [/PNB/, 'Punjab National Bank'],
  [/BOI|BOIIND/, 'Bank of India'],
  [/BOB|BARODA/, 'Bank of Baroda'],
  [/CANB/, 'Canara Bank'],
  [/UNION|UBOI/, 'Union Bank of India'],
  [/FEDBNK|FEDERAL/, 'Federal Bank'],
  [/RBL/, 'RBL Bank'],
  [/AUBANK|AUSFB/, 'AU Small Finance Bank'],
  [/PAYTM/, 'Paytm'],
  [/AIRTEL|AIRBNK/, 'Airtel Payments Bank'],
  [/AMEX/, 'American Express'],
  [/ONECRD|ONECARD/, 'OneCard'],
  [/SCBANK|STANCB/, 'Standard Chartered'],
  [/CITI/, 'Citibank'],
  [/HSBC/, 'HSBC'],
  [/JUPITER|FEDJUP/, 'Jupiter'],
  [/SLICE/, 'Slice'],
]

const ignorePatterns: [RegExp, string][] = [
  [/\b(otp|one[\s-]time password|verification code|passcode)\b/i, 'One-time password'],
  [/\b(will be debited|is due|due on|due date|payment due|minimum amount due|reminder|request(ed)? (money|payment)|has requested|collect request)\b/i, 'Reminder or request, not a completed payment'],
  [/\b(offer|cashback upto|pre-?approved|eligible for|apply now|win|congratulations|voucher code|emi conversion|limit (has been )?(increased|enhanced))\b/i, 'Promotion'],
  [/\b(mandate|autopay (set ?up|registered|created)|e-?mandate)\b(?![\s\S]*\b(debited|paid)\b)/i, 'Mandate setup, not a payment'],
]

const debitVerb = /\b(debited|debit(ed)? (for|with|by)|spent|paid|sent|withdrawn|withdrawal|purchase|txn of|transaction of|charged|deducted|used (at|for|on)|transferred to|dr\b)/i
const creditVerb = /\b(credited|received|deposited|refund(ed)?|reversed|reversal|cashback (of )?(rs|inr|₹)|added to|cr\b)/i
const failedPattern = /\b(failed|declined|unsuccessful|not processed|could not be processed|insufficient (funds|balance)|rejected)\b/i
const refundPattern = /\b(refund(ed)?|reversed|reversal|chargeback)\b/i

const amountPattern = /(?:rs\.?|inr|₹|mrp)\s*:?\s*([\d,]+(?:\.\d{1,2})?)|([\d,]+(?:\.\d{1,2})?)\s*(?:rs\.?|inr|rupees)\b/gi

function amounts(text: string): { value: number; index: number }[] {
  const found: { value: number; index: number }[] = []
  for (const match of text.matchAll(amountPattern)) {
    const raw = (match[1] ?? match[2] ?? '').replace(/,/g, '')
    const value = Number(raw)
    if (raw.length > 0 && Number.isFinite(value) && value > 0) found.push({ value, index: match.index ?? 0 })
  }
  return found
}

function bankFromSender(sender: string, body: string): string {
  const id = sender.toUpperCase().replace(/^[A-Z]{2}-/, '').replace(/-[A-Z]$/, '')
  for (const [pattern, name] of senders) if (pattern.test(id)) return name
  for (const [pattern, name] of senders) if (pattern.test(body.toUpperCase().replace(/\s+/g, ''))) return name
  return ''
}

/** Whether a sender looks like a business sender ID rather than a person's number. */
export function isLikelyFinancialSender(sender: string): boolean {
  return /^[A-Z]{2}-[A-Z0-9]{3,8}(-[A-Z])?$/i.test(sender.trim()) || /^[A-Z]{6}$/i.test(sender.trim())
}

function titleCase(text: string): string {
  return text
    .toLowerCase()
    .replace(/\b([a-z])/g, (letter) => letter.toUpperCase())
    .trim()
}

function cleanMerchant(raw: string): string {
  let text = raw.trim()
  // A VPA such as "swiggy.instamart@icici" becomes "Swiggy Instamart".
  const vpa = text.match(/^([a-z0-9._-]+)@[a-z]+$/i)
  if (vpa !== null) text = vpa[1]!.replace(/[._-]+/g, ' ').replace(/\d{4,}/g, '')
  text = text
    // Everything from a payment keyword or company suffix onwards is noise.
    .replace(/\b(upi|imps|neft|rtgs|ref(erence)?|txn|vpa|a\/c|ac|pvt|ltd|private|limited)\b.*$/i, '')
    .replace(/[^a-z0-9&'. -]/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (text.length < 2 || /^\d+$/.test(text)) return ''
  return titleCase(text.slice(0, 40))
}

const merchantPatterns: RegExp[] = [
  /\bto\s+vpa\s+([a-z0-9._-]+@[a-z]+)/i,
  /\bvpa\s+([a-z0-9._-]+@[a-z]+)/i,
  /\bat\s+([A-Za-z0-9&'. *-]{2,40}?)(?=\s+on\b|\s+via\b|\s+using\b|\s*[.,;]|\s+ref\b|\s+txn\b|\s+avl\b|$)/i,
  /;\s*([A-Za-z0-9&'. -]{2,40}?)\s+credited\b/i,
  /\bto\s+([A-Za-z0-9&'. @_-]{2,40}?)(?=\s+on\b|\s+ref\b|\s+upi\b|\s+via\b|\s*[.,;(]|\n|$)/i,
  /\bfrom\s+([A-Za-z0-9&'. @_-]{2,40}?)(?=\s+on\b|\s+ref\b|\s+upi\b|\s+via\b|\s*[.,;(]|\n|$)/i,
  /\bby\s+(?:neft|imps|rtgs|upi)?\s*(?:from\s+)?([A-Za-z0-9&'. -]{2,40}?)(?=\s+on\b|\s+ref\b|\s*[.,;(]|$)/i,
  /\binfo:?\s*(?:upi\/)?([A-Za-z0-9&'. -]{2,40}?)(?=\/|\s*[.,;]|$)/i,
]

/** Words that follow "from"/"to" but name the user's own account, not a counterparty. */
const ownAccountWords = /^(your |ur )?(a\/?c|acct|account|card|bank|savings|credit card|debit card|wallet)\b/i

function findMerchant(body: string): string {
  for (const pattern of merchantPatterns) {
    const match = body.match(pattern)
    const raw = match?.[1]
    if (raw === undefined || ownAccountWords.test(raw.trim())) continue
    const name = cleanMerchant(raw)
    if (name.length > 0 && !/^(rs|inr|your|ur|the|a)$/i.test(name)) return name
  }
  return ''
}

function findDate(body: string, receivedAt: number): number {
  const candidates = body.match(/\b(\d{4}-\d{1,2}-\d{1,2}|\d{1,2}[/-]\d{1,2}[/-]\d{2,4}|\d{1,2}[\s-][A-Za-z]{3,9}[\s-,]+\d{2,4})\b/g) ?? []
  for (const candidate of candidates) {
    const parsed = parseStatementDate(candidate)
    if (parsed === undefined) continue
    // Keep the delivery time when the message is about the same day, so ordering stays right.
    const sameDay = new Date(parsed).toDateString() === new Date(receivedAt).toDateString()
    if (sameDay) return receivedAt
    // Ignore implausible dates (a typo or a due date) more than 60 days from delivery.
    if (Math.abs(parsed - receivedAt) < 60 * 86400000 && parsed <= receivedAt + 86400000) return parsed
  }
  return receivedAt
}

/** Guesses the payment rail from bank text such as an SMS or a statement narration. */
export function paymentMethodFromText(body: string): PaymentMethod {
  if (/\b(upi|vpa|@ok|@ybl|@paytm|@axl|@ibl|gpay|phonepe|bhim)\b/i.test(body)) return 'upi'
  if (/\bcredit card\b|\bcc\b/i.test(body)) return 'credit_card'
  if (/\b(debit card|card (ending|no|xx|\*)|card x|pos\b|atm)\b/i.test(body)) return 'debit_card'
  if (/\b(neft|imps|rtgs|net ?banking|ach|nach)\b/i.test(body)) return 'bank_transfer'
  if (/\bwallet\b/i.test(body)) return 'wallet'
  return 'other'
}

function findReference(body: string): string {
  const match = body.match(/\b(?:upi\s*ref(?:erence)?(?:\s*no)?|ref(?:erence)?\s*(?:no|number|id)?|utr(?:\s*no)?|rrn|txn\s*(?:id|no)|transaction\s*id|imps\s*ref)\.?\s*[:#-]?\s*([a-z0-9]{6,24})\b/i)
  if (match?.[1] !== undefined && /\d/.test(match[1])) return match[1].toUpperCase()
  const upi = body.match(/\bupi[:/\s-]+(\d{10,14})\b/i)
  return upi?.[1] ?? ''
}

function findLast4(body: string): string {
  const match = body.match(/\b(?:a\/?c(?:count)?|acct|card|ending(?: in| with)?)\s*(?:no\.?|number)?\s*[:-]?\s*(?:[x*]+|\.+)?\s*(\d{3,4})\b/i) ?? body.match(/\b[x*]{2,}(\d{3,4})\b/i)
  return match?.[1] ?? ''
}

function findBalance(body: string): Paise | undefined {
  const match = body.match(/\b(?:avl\.?|available|avbl\.?|clear|closing|net)?\s*(?:bal(?:ance)?|limit)\b[^\d₹]{0,20}(?:rs\.?|inr|₹)?\s*:?\s*(-?[\d,]+(?:\.\d{1,2})?)/i)
  if (match?.[1] === undefined) return undefined
  const value = Number(match[1].replace(/,/g, ''))
  return Number.isFinite(value) ? toPaise(value) : undefined
}

export function parseBankSms(sender: string, body: string, receivedAt: number): SmsParseResult {
  const text = body.replace(/\s+/g, ' ').trim()
  for (const [pattern, reason] of ignorePatterns) if (pattern.test(text)) return { ok: false, reason }
  const found = amounts(text)
  if (found.length === 0) return { ok: false, reason: 'No amount' }

  const debitAt = text.search(debitVerb)
  const creditAt = text.search(creditVerb)
  if (debitAt < 0 && creditAt < 0) return { ok: false, reason: 'No debit or credit' }
  const refund = refundPattern.test(text)
  // When both verbs appear ("debited from your a/c ... credited to VPA x"), the earlier one
  // describes the user's account; refunds are always money in.
  let direction: 'debit' | 'credit'
  if (refund) direction = 'credit'
  else if (debitAt >= 0 && (creditAt < 0 || debitAt <= creditAt)) direction = 'debit'
  else direction = 'credit'

  // The transaction amount is the first amount; a later one is usually the balance.
  const amount = toPaise(found[0]!.value)
  const status: SmsStatus = failedPattern.test(text) ? 'failed' : refund ? 'refund' : 'completed'
  const atmWithdrawal = direction === 'debit' && /\b(atm|cash withdrawal|withdrawn at)\b/i.test(text)

  return {
    ok: true,
    value: {
      direction,
      status,
      amount,
      merchant: atmWithdrawal ? 'ATM withdrawal' : findMerchant(text),
      occurredAt: findDate(text, receivedAt),
      paymentMethod: atmWithdrawal ? 'debit_card' : paymentMethodFromText(text),
      bank: bankFromSender(sender, text),
      accountLast4: findLast4(text),
      reference: findReference(text),
      balance: found.length > 1 ? findBalance(text) : undefined,
      atmWithdrawal,
    },
  }
}

/** The account an SMS most likely refers to: same last digits, else same bank and kind, else any of the kind. */
export function accountForSms(sms: ParsedSms, accounts: Account[]): Account | undefined {
  if (sms.accountLast4.length > 0) {
    const exact = accounts.find((account) => account.last4.length > 0 && account.last4 === sms.accountLast4)
    if (exact !== undefined) return exact
  }
  const kind = sms.paymentMethod === 'credit_card' ? 'credit_card' : 'bank'
  const ofKind = accounts.filter((account) => account.kind === kind)
  // Without a matching account number, an account at the same bank is the likeliest; the entry
  // still waits for review, where the account can be changed.
  const bank = sms.bank.toLowerCase()
  const sameBank = bank.length > 0 ? ofKind.find((account) => `${account.institution} ${account.name}`.toLowerCase().includes(bank)) : undefined
  return sameBank ?? ofKind[0] ?? accounts.find((account) => account.kind !== 'cash') ?? accounts[0]
}
