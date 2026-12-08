import { addDays, addMonths, endOfDay, endOfMonth, monthName, startOfDay, startOfMonth, startOfWeek, startOfYear, type DateRange } from '../domain/dates'
import { parseAmount, type Paise } from '../domain/money'
import { parsePhrase, wordsToDigits } from '../domain/phrase'

/**
 * Turns a typed or spoken question into a structured request. This is deliberately rule based and
 * runs on the device: it only decides *what* to compute. Every number in an answer comes from the
 * database in `engine.ts`, never from this step, so a misread question can give the wrong topic
 * but never a wrong total.
 */

export interface Period {
  range: DateRange
  /** Words for the period as used in a sentence, such as "this month" or "in October". */
  label: string
  /** True when the question named the period; otherwise a default was chosen. */
  explicit: boolean
}

export type Intent =
  | { kind: 'help' }
  | { kind: 'spend'; period: Period; categoryIds: string[]; merchant?: string }
  | { kind: 'income'; period: Period }
  | { kind: 'breakdown'; period: Period }
  | { kind: 'compare'; period: Period; categoryIds: string[] }
  | { kind: 'top_transactions'; period: Period; categoryIds: string[] }
  | { kind: 'top_merchants'; period: Period }
  | { kind: 'subscriptions' }
  | { kind: 'savings' }
  | { kind: 'budget_review' }
  | { kind: 'unusual' }
  | { kind: 'balance' }
  | { kind: 'summary'; period: Period }
  | { kind: 'find'; period?: Period; search: string }
  | { kind: 'duplicates' }
  | { kind: 'create_transaction'; text: string }
  | { kind: 'create_budget'; amount?: Paise; categoryId: string | null; weekly: boolean }
  | { kind: 'categorize'; merchant: string; categoryId: string }
  | { kind: 'unknown'; text: string }

export interface IntentContext {
  now: number
  categories: { id: string; name: string; kind: 'expense' | 'income' }[]
}

/** Everyday words for the built-in categories, so "eating out" finds Food & dining. */
const aliases: Record<string, string[]> = {
  food: ['food', 'eating out', 'eating outside', 'eat out', 'dining', 'restaurant', 'restaurants', 'takeaway', 'take away', 'delivery', 'swiggy', 'zomato', 'lunch', 'dinner', 'breakfast', 'coffee', 'cafe', 'cafes', 'chai', 'snacks'],
  groceries: ['grocery', 'groceries', 'grocer', 'vegetables', 'kirana', 'supermarket', 'blinkit', 'zepto', 'bigbasket', 'instamart'],
  transport: ['transport', 'commute', 'commuting', 'cab', 'cabs', 'taxi', 'uber', 'ola', 'rapido', 'metro', 'auto', 'autos', 'bus'],
  fuel: ['fuel', 'petrol', 'diesel', 'cng'],
  shopping: ['shopping', 'clothes', 'clothing', 'amazon', 'flipkart', 'myntra', 'ajio', 'electronics'],
  bills: ['bills', 'bill', 'utilities', 'utility', 'electricity', 'power bill', 'water bill', 'internet', 'broadband', 'wifi', 'mobile recharge', 'recharge', 'phone bill', 'gas'],
  rent: ['rent', 'house rent'],
  entertainment: ['entertainment', 'movies', 'movie', 'cinema', 'concerts', 'games', 'gaming', 'outings'],
  subscriptions: ['subscriptions', 'subscription', 'ott', 'streaming', 'netflix', 'spotify', 'prime', 'hotstar'],
  health: ['health', 'medical', 'medicine', 'medicines', 'doctor', 'doctors', 'hospital', 'pharmacy', 'chemist'],
  travel: ['travel', 'travelling', 'traveling', 'trips', 'trip', 'holiday', 'holidays', 'vacation', 'flights', 'flight', 'hotel', 'hotels', 'train tickets'],
  education: ['education', 'school', 'college', 'fees', 'tuition', 'courses', 'course', 'books'],
  personal_care: ['personal care', 'salon', 'haircut', 'grooming', 'spa'],
  fitness: ['fitness', 'gym', 'yoga', 'sports'],
  gifts: ['gifts', 'gift', 'donations', 'donation', 'charity'],
  family: ['family', 'kids', 'children', 'parents'],
  emi: ['emi', 'emis', 'loan', 'loans'],
  insurance: ['insurance', 'premium', 'premiums'],
  investments: ['investments', 'investment', 'investing', 'sip', 'sips', 'mutual funds', 'stocks'],
  home: ['home services', 'repairs', 'maintenance', 'maid', 'cook', 'cleaning'],
  cash_withdrawal: ['cash withdrawal', 'atm', 'withdrawals'],
  salary: ['salary', 'paycheck', 'pay cheque'],
  freelance: ['freelance', 'freelancing', 'side income', 'clients'],
  interest: ['interest', 'dividends', 'dividend'],
  refund: ['refunds', 'refund', 'cashback'],
}

const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Category IDs named in the text, longest phrase first so "personal care" beats "care". */
export function findCategories(text: string, categories: IntentContext['categories']): string[] {
  const phrases: { phrase: string; id: string }[] = []
  for (const category of categories) {
    const name = category.name.toLowerCase()
    phrases.push({ phrase: name, id: category.id })
    // "Food & dining" → "food"; "Bills & utilities" → "bills".
    const head = name.split(/\s*(?:&|and|,)\s*/)[0]
    if (head !== undefined && head !== name && head.length >= 4) phrases.push({ phrase: head, id: category.id })
    for (const alias of aliases[category.id] ?? []) phrases.push({ phrase: alias, id: category.id })
  }
  phrases.sort((a, b) => b.phrase.length - a.phrase.length)
  const found: string[] = []
  let rest = ` ${text} `
  for (const { phrase, id } of phrases) {
    const pattern = new RegExp(`\\b${escape(phrase)}\\b`)
    if (pattern.test(rest)) {
      if (!found.includes(id)) found.push(id)
      rest = rest.replace(pattern, ' ')
    }
  }
  return found
}

const months = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december']
const monthPattern = new RegExp(`\\b(${months.map((month) => `${month}|${month.slice(0, 3)}`).join('|')})\\b(?:\\s+(\\d{4}))?`)

function range(start: number, end: number): DateRange {
  return { start, end }
}

/** The period a question is about, if it names one. */
export function findPeriod(text: string, now: number): Period | undefined {
  const today = startOfDay(now)
  const make = (r: DateRange, label: string): Period => ({ range: r, label, explicit: true })
  if (/\btoday\b/.test(text)) return make(range(today, endOfDay(now)), 'today')
  if (/\byesterday\b/.test(text)) return make(range(addDays(today, -1), today - 1), 'yesterday')
  if (/\b(this|current) week\b/.test(text)) return make(range(startOfWeek(now), endOfDay(now)), 'this week')
  if (/\blast week\b/.test(text)) {
    const start = addDays(startOfWeek(now), -7)
    return make(range(start, startOfWeek(now) - 1), 'last week')
  }
  if (/\b(last|previous|past) month\b/.test(text)) {
    const start = addMonths(startOfMonth(now), -1)
    return make(range(start, endOfMonth(start)), 'last month')
  }
  if (/\b(this|current) month\b/.test(text)) return make(range(startOfMonth(now), endOfDay(now)), 'this month')
  if (/\b(last|previous) year\b/.test(text)) {
    const start = startOfYear(startOfYear(now) - 1)
    return make(range(start, startOfYear(now) - 1), 'last year')
  }
  if (/\b(this|current) year\b|\bso far this year\b|\bytd\b|\byear to date\b/.test(text)) return make(range(startOfYear(now), endOfDay(now)), 'this year')
  const lastN = text.match(/\b(?:last|past|previous)\s+(\d{1,3})\s+(day|days|week|weeks|month|months)\b/)
  if (lastN !== null) {
    const count = Math.max(1, Math.min(Number(lastN[1]), 400))
    const unit = lastN[2]!
    if (unit.startsWith('day')) return make(range(addDays(today, -(count - 1)), endOfDay(now)), `in the last ${count} days`)
    if (unit.startsWith('week')) return make(range(addDays(today, -(count * 7 - 1)), endOfDay(now)), `in the last ${count} weeks`)
    return make(range(addMonths(startOfMonth(now), -(count - 1)), endOfDay(now)), `in the last ${count} months`)
  }
  const month = text.match(monthPattern)
  // "May" is also a verb: only read it as a month when the sentence says so.
  const ambiguous = month !== null && month[1] === 'may' && month[2] === undefined && !/\b(in|during|for|of|since|through|until) may\b/.test(text)
  if (month !== null && !ambiguous) {
    const index = months.findIndex((name) => name.startsWith(month[1]!))
    const current = new Date(now)
    let year = month[2] !== undefined ? Number(month[2]) : current.getFullYear()
    // "in October" asked in March means last October.
    if (month[2] === undefined && index > current.getMonth()) year -= 1
    const start = new Date(year, index, 1).getTime()
    const label = year === current.getFullYear() ? `in ${monthName(start)}` : `in ${monthName(start)} ${year}`
    return make(range(start, Math.min(endOfMonth(start), endOfDay(now))), label)
  }
  return undefined
}

export function thisMonth(now: number): Period {
  return { range: range(startOfMonth(now), endOfDay(now)), label: 'this month', explicit: false }
}

/** Words that carry no meaning for a search. */
const filler = /\b(how|much|many|did|do|does|i|i've|ive|me|my|mine|we|our|the|a|an|on|at|in|for|from|to|with|spend|spent|spending|pay|paid|show|list|find|search|look|for|all|transactions?|payments?|expenses?|purchases?|orders?|money|total|so|far|this|last|past|month|week|year|today|yesterday|please|what|was|is|are|of|and|any|there|have|has|had|cost|costs)\b/g

function cleanSearch(text: string): string {
  return text.replace(monthPattern, ' ').replace(/\b\d{1,3}\s+(days?|weeks?|months?)\b/g, ' ').replace(filler, ' ').replace(/[^\p{L}\p{N}&' -]/gu, ' ').replace(/\s+/g, ' ').trim()
}

/** "at Swiggy", "on Amazon": the merchant a spending question is about, if any. */
function findMerchant(text: string): string | undefined {
  const match = text.match(/\b(?:at|on|from|with|to)\s+([\p{L}\p{N}][\p{L}\p{N}&'.-]*(?:\s+[\p{L}\p{N}][\p{L}\p{N}&'.-]*){0,2})/u)
  if (match === null) return undefined
  const words = cleanSearch(match[1]!)
  return words.length >= 2 ? words : undefined
}

function normalise(raw: string): string {
  return wordsToDigits(
    raw
      .toLowerCase()
      .replace(/[’‘]/g, "'")
      .replace(/[“”"]/g, '')
      .replace(/[?!.]+$/g, '')
      .replace(/\s+/g, ' ')
      .trim(),
  )
}

function amountIn(text: string): Paise | undefined {
  const match = text.match(/(?:₹|rs\.?|inr)?\s*(\d[\d,]*(?:\.\d+)?\s*(?:k|lakhs?|lac|crores?|cr)?)\b/)
  return match === null ? undefined : parseAmount(match[1]!.trim())
}

export function parseIntent(raw: string, context: IntentContext): Intent {
  const text = normalise(raw)
  const { now, categories } = context
  if (text.length === 0 || /^(help|hi|hello|hey|what can you do|what can i ask|how does this work)\b/.test(text)) return { kind: 'help' }

  const period = findPeriod(text, now)
  const categoryIds = findCategories(text, categories)
  const expenseCategoryIds = categoryIds.filter((id) => categories.find((category) => category.id === id)?.kind !== 'income')

  // Requests that change records come first, so "set a budget of 5000 for food" is not read as an expense.
  if (/\bbudget\b/.test(text) && /\b(set|create|make|add|start|new|put)\b/.test(text) && amountIn(text) !== undefined) {
    return { kind: 'create_budget', amount: amountIn(text), categoryId: expenseCategoryIds[0] ?? null, weekly: /\bweek(ly)?\b/.test(text) }
  }
  const recategorise = text.match(/^(?:please\s+)?(?:re-?categori[sz]e|categori[sz]e|mark|move|put|file|tag)\s+(?:all\s+)?(?:my\s+)?(?:the\s+)?(?:transactions?\s+|payments?\s+|expenses?\s+)?(?:from\s+|at\s+|to\s+)?(.+?)\s+(?:as|to|under|in|into)\s+(.+)$/)
  if (recategorise !== null) {
    const target = findCategories(recategorise[2]!, categories)[0]
    const merchant = cleanSearch(recategorise[1]!)
    if (target !== undefined && merchant.length >= 2) return { kind: 'categorize', merchant, categoryId: target }
  }

  if (/\bduplicates?\b|\bdouble[- ]?(charged|counted|entr(y|ies))\b|\bcharged twice\b|\bentered twice\b/.test(text)) return { kind: 'duplicates' }
  if (/\b(unusual|odd|strange|weird|anomal\w*|suspicious|out of the ordinary|spikes?)\b/.test(text)) return { kind: 'unusual' }
  if (/\b(can|could|will|would) i save\b|\bsave (this|next) month\b|\bhow much (will|would) i (have )?(left|save)\b|\b(savings|money) left\b|\bsavings potential\b|\bend of (the )?month\b/.test(text)) return { kind: 'savings' }
  if (/\bbudgets?\b/.test(text) && /\b(suggest\w*|recommend\w*|adjust\w*|should|change|review|how are|how am i|over|on track|doing|advice|ideas?|status|check)\b/.test(text)) return { kind: 'budget_review' }
  if (/\b(which|what|list|show|any|my|find|all)\b.*\b(subscriptions?|recurring|repeating|regular payments?|standing instructions?|autopays?|mandates?)\b|^(subscriptions?|recurring( payments)?)$/.test(text)) return { kind: 'subscriptions' }
  if (/\b(net worth|balances?|how much (money )?do i have|total money|in my accounts?)\b/.test(text)) return { kind: 'balance' }
  if (/\b(summary|summari[sz]e|report|overview|recap|review my)\b/.test(text)) return { kind: 'summary', period: period ?? thisMonth(now) }
  if (/\b(compare|compared|comparison|vs\.?|versus|than (last|previous|usual)|increase[ds]?|go(ne)? up|went up|decrease[ds]?|go(ne)? down|went down|more than|less than|changed?|trend)\b/.test(text)) {
    return { kind: 'compare', period: period ?? thisMonth(now), categoryIds: expenseCategoryIds }
  }
  if (/\b(which|top|most|favourite|favorite|biggest)\b.*\b(merchants?|shops?|stores?|places?|brands?|apps?)\b/.test(text)) return { kind: 'top_merchants', period: period ?? thisMonth(now) }
  if (/\bwhere (did|does|do|is|has|have)\b.*\b(money|spending|salary|it)\b|\bmost of my money\b|\b(biggest|top|largest|main) (spending )?categor|\bspending by categor|\bbreak ?down\b|\bspend (the )?most on\b|\bwhat did i spend (the )?most on\b|\bwhat am i spending on\b/.test(text)) {
    return { kind: 'breakdown', period: period ?? thisMonth(now) }
  }
  if (/\b(biggest|largest|highest|top|most expensive|large|big|costliest)\b.*\b(transactions?|expenses?|purchases?|payments?|spends?|bills?)\b/.test(text)) {
    return { kind: 'top_transactions', period: period ?? thisMonth(now), categoryIds: expenseCategoryIds }
  }

  const question = /^(how|what|what's|whats|when|where|which|why|did|do|does|am|have|has|is|are|can|show|list|tell|give)\b/.test(text) || raw.trim().endsWith('?')
  if (question && /\b(earn|earned|earning|income|made|make|received|got paid|credited|salary)\b/.test(text) && !/\b(spend|spent)\b/.test(text)) return { kind: 'income', period: period ?? thisMonth(now) }
  if (question && /\b(spend|spent|spending|expenses?|cost|costs|pay|paid|outflow|blow|blew|burn)\b/.test(text)) {
    return { kind: 'spend', period: period ?? thisMonth(now), categoryIds: expenseCategoryIds, merchant: expenseCategoryIds.length === 0 ? findMerchant(text) : undefined }
  }
  if (/^(find|search|look for|show|list|get)\b/.test(text)) {
    const search = cleanSearch(text)
    if (search.length >= 2) return { kind: 'find', period, search }
    if (expenseCategoryIds.length > 0) return { kind: 'top_transactions', period: period ?? thisMonth(now), categoryIds: expenseCategoryIds }
  }

  const phrase = parsePhrase(raw, now)
  if (!question && phrase.kind === 'entry' && phrase.entry.amount !== undefined) return { kind: 'create_transaction', text: raw.trim() }

  // A bare topic such as "groceries last month" or "food".
  if (expenseCategoryIds.length > 0) return { kind: 'spend', period: period ?? thisMonth(now), categoryIds: expenseCategoryIds }
  return { kind: 'unknown', text: raw.trim() }
}
