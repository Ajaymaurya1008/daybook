import { suggestCategory } from './categorize'
import { addDays, startOfDay } from './dates'
import { parseAmount, type Paise } from './money'
import type { PaymentMethod, TransactionType } from './types'

/**
 * Understands short spoken or typed money phrases such as "I spent 250 rupees on lunch",
 * "paid 1200 for electricity yesterday using UPI" or "received 15,000 from Rahul". Parsing is rule
 * based and runs on the device; the result is always shown as an editable preview before saving.
 */
export interface PhraseEntry {
  type: TransactionType
  amount?: Paise
  merchant: string
  note: string
  categoryId?: string
  categoryReason?: string
  occurredAt: number
  /** True when the phrase named a day; otherwise the entry defaults to now. */
  dateMentioned: boolean
  paymentMethod?: PaymentMethod
  /** Name of an account mentioned in the phrase, matched against the user's accounts. */
  accountId?: string
}

export type PhraseResult = { kind: 'entry'; entry: PhraseEntry } | { kind: 'question'; text: string } | { kind: 'unknown'; text: string }

const units: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
  twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
}
const scales: Record<string, number> = { hundred: 100, thousand: 1000, k: 1000, lakh: 100000, lakhs: 100000, lac: 100000, crore: 10000000, crores: 10000000 }

/** Turns number words ("two thousand five hundred") into digits so amounts read the same either way. */
export function wordsToDigits(text: string): string {
  return text.replace(/\b((?:zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|lakhs?|lac|crores?|and|a)(?:[\s-]+|$))+/gi, (phrase) => {
    const words = phrase.toLowerCase().split(/[\s-]+/).filter((word) => word.length > 0 && word !== 'and')
    if (words.length === 0 || words.every((word) => word === 'a')) return phrase
    let total = 0
    let current = 0
    let used = false
    for (const word of words) {
      if (word === 'a') {
        current = current === 0 ? 1 : current
        continue
      }
      if (units[word] !== undefined) {
        current += units[word]!
        used = true
      } else if (word === 'hundred') {
        current = (current === 0 ? 1 : current) * 100
        used = true
      } else if (scales[word] !== undefined) {
        total += (current === 0 ? 1 : current) * scales[word]!
        current = 0
        used = true
      }
    }
    if (!used) return phrase
    const trailing = /\s$/.test(phrase) ? ' ' : ''
    return `${total + current}${trailing}`
  })
}

const weekdays = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']
const monthNames = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december']

function findDate(text: string, now: number): { time: number; matched: string } | undefined {
  const today = startOfDay(now)
  const at = (day: number) => (day === today ? now : day + 12 * 3600000)
  let match = text.match(/\bday before yesterday\b/)
  if (match !== null) return { time: at(addDays(today, -2)), matched: match[0] }
  match = text.match(/\byesterday\b/)
  if (match !== null) return { time: at(addDays(today, -1)), matched: match[0] }
  match = text.match(/\b(today|this morning|tonight|this evening)\b/)
  if (match !== null) return { time: now, matched: match[0] }
  match = text.match(/\b(\d{1,2}) days? ago\b/)
  if (match !== null) return { time: at(addDays(today, -Number(match[1]))), matched: match[0] }
  match = text.match(/\b(?:last|on|this past)\s+(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/)
  if (match !== null) {
    const target = weekdays.indexOf(match[1]!)
    let day = addDays(today, -1)
    while (new Date(day).getDay() !== target) day = addDays(day, -1)
    return { time: at(day), matched: match[0] }
  }
  match = text.match(/\bon\s+(?:the\s+)?(\d{1,2})(?:st|nd|rd|th)?(?:\s+of)?\s+(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec)\b/)
  if (match !== null) {
    const month = monthNames.findIndex((name) => name.startsWith(match![2]!.slice(0, 3)))
    const year = new Date(now).getFullYear()
    let time = new Date(year, month, Number(match[1]), 12).getTime()
    if (time > now + 86400000) time = new Date(year - 1, month, Number(match[1]), 12).getTime()
    return { time, matched: match[0] }
  }
  return undefined
}

const methods: [RegExp, PaymentMethod][] = [
  [/\b(upi|gpay|google pay|phonepe|phone pe|bhim|paytm upi)\b/, 'upi'],
  [/\bcredit card\b/, 'credit_card'],
  [/\b(debit card|card)\b/, 'debit_card'],
  [/\b(cash)\b/, 'cash'],
  [/\b(net ?banking|bank transfer|neft|imps|rtgs)\b/, 'bank_transfer'],
  [/\b(wallet|paytm wallet|amazon pay)\b/, 'wallet'],
]

const questionStart = /^(how much|how many|what|what's|whats|when|where|which|why|show|list|tell me|did i|do i|am i|have i|compare|summari[sz]e|top|biggest|largest)\b/

const incomeVerbs = /\b(received|got|earned|credited|salary|refund(ed)?|income|was paid|got paid|returned|reimbursed)\b/
const expenseVerbs = /\b(spent|spend|paid|pay|bought|buy|purchased|gave|sent|transferred|ordered|cost|bill|expense|add|log|record)\b/

/** Strips filler so "on lunch", "for electricity" or "at Starbucks" can name the merchant. */
function findCounterparty(text: string, type: TransactionType): string {
  const patterns = type === 'income'
    ? [/\bfrom\s+(.+?)(?=\s+(?:for|on|via|using|by|through|in|to|yesterday|today)\b|$)/, /\bfor\s+(.+?)(?=\s+(?:from|on|via|using|by|through|yesterday|today)\b|$)/]
    : [/\bat\s+(.+?)(?=\s+(?:for|on|via|using|by|through|with|from|yesterday|today)\b|$)/, /\bto\s+(.+?)(?=\s+(?:for|on|via|using|by|through|with|yesterday|today)\b|$)/, /\b(?:for|on)\s+(.+?)(?=\s+(?:at|from|to|via|using|by|through|with|on|yesterday|today)\b|$)/]
  for (const pattern of patterns) {
    const match = text.match(pattern)
    const value = match?.[1]?.replace(/\b(my|the|a|an|some)\b/g, ' ').replace(/\s+/g, ' ').trim()
    if (value !== undefined && value.length > 1 && !/^\d/.test(value)) {
      return value.replace(/\b([a-z])/g, (letter) => letter.toUpperCase()).slice(0, 40)
    }
  }
  return ''
}

export function parsePhrase(raw: string, now: number, accounts: { id: string; name: string }[] = []): PhraseResult {
  const original = raw.trim()
  const text = wordsToDigits(original.toLowerCase().replace(/[?!]+$/, '').replace(/[“”"]/g, '').replace(/\.$/, '')).replace(/\s+/g, ' ').trim()
  if (text.length === 0) return { kind: 'unknown', text: original }
  if (questionStart.test(text) || original.endsWith('?')) return { kind: 'question', text: original }

  const amountMatch = text.match(/(?:₹|rs\.?|inr)\s*([\d,]+(?:\.\d+)?\s*(?:k|lakhs?|lac|crores?|cr)?)\b|\b([\d,]+(?:\.\d+)?\s*(?:k|lakhs?|lac|crores?|cr)?)\s*(?:rupees?|rs\.?|inr|bucks)?\b/)
  const amountText = (amountMatch?.[1] ?? amountMatch?.[2])?.trim()
  const amount = amountText !== undefined ? parseAmount(amountText) : undefined

  const type: TransactionType = incomeVerbs.test(text) && !/\b(spent|paid for|bought)\b/.test(text) ? 'income' : 'expense'
  if (amount === undefined && !expenseVerbs.test(text) && !incomeVerbs.test(text)) return { kind: 'unknown', text: original }

  // Remove the amount, date and payment words before looking for the merchant.
  const date = findDate(text, now)
  let rest = text
  if (amountMatch !== null) rest = rest.replace(amountMatch[0], ' ')
  if (date !== undefined) rest = rest.replace(date.matched, ' ')
  let paymentMethod: PaymentMethod | undefined
  for (const [pattern, method] of methods) {
    const match = rest.match(pattern)
    if (match !== null) {
      paymentMethod = method
      rest = rest.replace(new RegExp(`\\b(using|via|with|by|through|in|on)?\\s*${match[0]}\\b`), ' ')
      break
    }
  }
  let accountId: string | undefined
  for (const account of accounts) {
    const name = account.name.toLowerCase()
    if (name.length > 2 && rest.includes(name)) {
      accountId = account.id
      rest = rest.replace(new RegExp(`\\b(from|using|via|with|on|in)?\\s*(my\\s+)?${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(\\s+account)?\\b`), ' ')
      break
    }
  }
  rest = rest.replace(/\b(i|i've|ive|just|have|has|had|please|add|log|record|an?|expense|of|rupees?|rs|bucks|worth|me)\b/g, ' ').replace(/\s+/g, ' ').trim()

  const merchant = findCounterparty(rest, type)
  const suggestion = suggestCategory({ merchant, note: text, type })
  return {
    kind: 'entry',
    entry: {
      type,
      amount,
      merchant,
      note: original,
      categoryId: suggestion?.categoryId,
      categoryReason: suggestion?.reason,
      occurredAt: date?.time ?? now,
      dateMentioned: date !== undefined,
      paymentMethod,
      accountId,
    },
  }
}
