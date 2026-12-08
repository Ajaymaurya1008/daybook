import type { TransactionSource, TransactionType } from './types'

/**
 * Smart categorisation. Signals are combined in order of how much they should be trusted:
 *
 * 1. A rule the user taught by correcting a category for this merchant.
 * 2. The category the user most often chose for this merchant in their own history.
 * 3. Built-in knowledge of Indian merchants and keywords in the merchant or description.
 * 4. The transaction source and type (for example, SMS credits that look like salary).
 *
 * Each suggestion carries a confidence and a human-readable reason, so the UI can explain why it
 * picked a category and the user can correct it. Corrections feed back in as rule 1.
 */
export interface CategorySuggestion {
  categoryId: string
  confidence: number
  reason: string
}

export interface CategorizeInput {
  merchant: string
  note?: string
  type: TransactionType
  source?: TransactionSource
  amount?: number
}

export interface CategoryHistory {
  /** Category the user explicitly assigned to this merchant key, if any. */
  learnedRule(merchantKey: string): string | undefined
  /** Most frequent confirmed category for this merchant key with its share of that merchant's transactions. */
  mostFrequent(merchantKey: string): { categoryId: string; share: number; count: number } | undefined
}

/** Normalises merchant names so "SWIGGY*ORDER 8812", "Swiggy" and "swiggy instamart" group sensibly. */
export function merchantKey(merchant: string): string {
  return merchant
    .toLowerCase()
    .replace(/[*#@_]/g, ' ')
    .replace(/\b(pvt|private|ltd|limited|llp|inc|india|technologies|tech|services|retail|payments?|upi|pos|ecom|online|order|txn|ref)\b/g, ' ')
    .replace(/\d{3,}/g, ' ')
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .slice(0, 3)
    .join(' ')
}

interface KeywordRule {
  categoryId: string
  keywords: string[]
}

const expenseRules: KeywordRule[] = [
  { categoryId: 'groceries', keywords: ['blinkit', 'zepto', 'bigbasket', 'bb now', 'instamart', 'dmart', 'jiomart', 'more retail', 'reliance fresh', 'spencers', 'nature basket', 'grocery', 'grocer', 'kirana', 'supermarket', 'vegetables', 'fruits', 'milk', 'dunzo', 'swiggy instamart', 'amazon fresh', 'country delight'] },
  { categoryId: 'food', keywords: ['swiggy', 'zomato', 'eatsure', 'dominos', 'domino', 'pizza hut', 'mcdonald', 'kfc', 'burger king', 'subway', 'starbucks', 'chaayos', 'third wave', 'blue tokai', 'cafe', 'coffee', 'restaurant', 'brasserie', 'bistro', 'diner', 'eatery', 'canteen', ' mess ', 'dhaba', 'naan', 'paneer', 'thali', 'dosa', 'biryani', 'haldiram', 'bikanervala', 'barbeque nation', 'lunch', 'dinner', 'breakfast', 'snacks', 'tea', 'chai', 'food', 'eat', 'meal', 'bakery', 'theobroma', 'faasos', 'behrouz', 'box8', 'wow momo'] },
  { categoryId: 'transport', keywords: ['uber', 'ola', 'rapido', 'namma yatri', 'blusmart', 'metro', 'dmrc', 'bmrcl', 'auto', 'cab', 'taxi', 'bus', 'redbus', 'fastag', 'parking', 'toll', 'local train'] },
  { categoryId: 'fuel', keywords: ['indian oil', 'iocl', 'hpcl', 'hindustan petroleum', 'bharat petroleum', 'bpcl', 'shell', 'nayara', 'petrol', 'diesel', 'fuel', 'cng'] },
  { categoryId: 'shopping', keywords: ['amazon', 'flipkart', 'myntra', 'ajio', 'meesho', 'nykaa fashion', 'tata cliq', 'croma', 'reliance digital', 'vijay sales', 'decathlon', 'ikea', 'h&m', 'zara', 'uniqlo', 'lifestyle', 'westside', 'pantaloons', 'shoppers stop', 'apple store', 'shopping', 'clothes', 'shoes', 'electronics'] },
  { categoryId: 'bills', keywords: ['electricity', 'bescom', 'tata power', 'adani electricity', 'msedcl', 'bses', 'tneb', 'water bill', 'gas bill', 'mahanagar gas', 'indane', 'hp gas', 'bharat gas', 'jio', 'airtel', 'vodafone', ' vi ', 'bsnl', 'act fibernet', 'hathway', 'broadband', 'recharge', 'postpaid', 'prepaid', 'dth', 'tata play', 'bill payment', 'utility', 'maintenance'] },
  { categoryId: 'rent', keywords: ['rent', 'nobroker', 'nestaway', 'landlord', 'house rent', 'pg ', 'hostel'] },
  { categoryId: 'subscriptions', keywords: ['netflix', 'hotstar', 'disney', 'prime video', 'amazon prime', 'spotify', 'youtube premium', 'apple music', 'icloud', 'google one', 'jiocinema', 'sonyliv', 'zee5', 'chatgpt', 'openai', 'claude', 'notion', 'linkedin premium', 'subscription', 'membership', 'audible', 'kindle unlimited'] },
  { categoryId: 'entertainment', keywords: ['bookmyshow', 'pvr', 'inox', 'cinepolis', 'movie', 'concert', 'district', 'paytm insider', 'steam', 'playstation', 'xbox', 'gaming', 'bowling', 'smaaash'] },
  { categoryId: 'health', keywords: ['apollo', 'pharmeasy', '1mg', 'tata 1mg', 'netmeds', 'medplus', 'practo', 'hospital', 'clinic', 'pharmacy', 'chemist', 'medical', 'doctor', 'diagnostic', 'lab', 'thyrocare', 'dr lal', 'dental', 'medicine'] },
  { categoryId: 'fitness', keywords: ['cult', 'cultfit', 'gym', 'fitness', 'yoga', 'healthifyme', 'anytime fitness', 'gold gym'] },
  { categoryId: 'travel', keywords: ['irctc', 'indigo', 'air india', 'vistara', 'akasa', 'spicejet', 'makemytrip', 'goibibo', 'cleartrip', 'yatra', 'ixigo', 'easemytrip', 'booking.com', 'agoda', 'airbnb', 'oyo', 'taj hotels', 'marriott', 'hotel', 'flight', 'train ticket', 'trip', 'zoomcar'] },
  { categoryId: 'education', keywords: ['byju', 'unacademy', 'udemy', 'coursera', 'upgrad', 'school fee', 'college', 'tuition', 'books', 'course', 'exam fee', 'vedantu'] },
  { categoryId: 'personal_care', keywords: ['urban company salon', 'salon', 'spa', 'haircut', 'barber', 'nykaa', 'purplle', 'mamaearth', 'grooming', 'lakme'] },
  { categoryId: 'gifts', keywords: ['gift', 'donation', 'charity', 'temple', 'giveindia', 'ketto', 'milaap', 'ferns n petals', 'fnp', 'igp'] },
  { categoryId: 'emi', keywords: ['emi', 'loan', 'bajaj finserv', 'home loan', 'car loan', 'personal loan', 'credit card bill', 'card payment', 'cred'] },
  { categoryId: 'insurance', keywords: ['insurance', 'lic', 'hdfc life', 'icici lombard', 'icici prudential', 'max life', 'star health', 'acko', 'digit insurance', 'policybazaar', 'premium'] },
  { categoryId: 'investments', keywords: ['zerodha', 'groww', 'upstox', 'kuvera', 'coin', 'sip', 'mutual fund', 'nps', 'ppf', 'smallcase', 'indmoney', 'etmoney', 'paytm money', 'fixed deposit', 'recurring deposit', 'stocks', 'gold bond', 'sgb'] },
  { categoryId: 'home', keywords: ['urban company', 'urbanclap', 'plumber', 'electrician', 'carpenter', 'pest control', 'laundry', 'dry clean', 'maid', 'cook', 'housekeeping', 'furniture', 'pepperfry', 'home centre'] },
  { categoryId: 'family', keywords: ['firstcry', 'hopscotch', 'daycare', 'toys', 'kids', 'mom', 'dad', 'parents'] },
  { categoryId: 'cash_withdrawal', keywords: ['atm', 'cash withdrawal', 'atw', 'nfs cash'] },
]

const incomeRules: KeywordRule[] = [
  { categoryId: 'salary', keywords: ['salary', 'sal ', 'payroll', 'wages', 'stipend'] },
  { categoryId: 'freelance', keywords: ['freelance', 'invoice', 'consulting', 'upwork', 'fiverr', 'client', 'project payment'] },
  { categoryId: 'interest', keywords: ['interest', 'int.pd', 'int pd', 'dividend', 'div ', 'fd maturity', 'savings interest'] },
  { categoryId: 'refund', keywords: ['refund', 'reversal', 'reversed', 'cashback', 'cash back', 'chargeback', 'returned'] },
]

function keywordMatch(text: string, rules: KeywordRule[]): { categoryId: string; keyword: string } | undefined {
  const haystack = ` ${text.toLowerCase()} `
  let best: { categoryId: string; keyword: string } | undefined
  for (const rule of rules) {
    for (const keyword of rule.keywords) {
      if (haystack.includes(keyword) && (best === undefined || keyword.length > best.keyword.length)) {
        best = { categoryId: rule.categoryId, keyword: keyword.trim() }
      }
    }
  }
  return best
}

function capitalise(word: string): string {
  return word.length === 0 ? word : word[0]!.toUpperCase() + word.slice(1)
}

/** Returns the best category for a transaction, or undefined when there is no useful signal. */
export function suggestCategory(input: CategorizeInput, history?: CategoryHistory): CategorySuggestion | undefined {
  if (input.type === 'transfer') return undefined
  const key = merchantKey(input.merchant)

  if (history !== undefined && key.length > 0) {
    const learned = history.learnedRule(key)
    if (learned !== undefined) {
      return { categoryId: learned, confidence: 0.97, reason: `You categorised ${capitalise(key)} this way before` }
    }
    const frequent = history.mostFrequent(key)
    if (frequent !== undefined && frequent.count >= 2 && frequent.share >= 0.6) {
      return {
        categoryId: frequent.categoryId,
        confidence: Math.min(0.92, 0.6 + frequent.share * 0.3),
        reason: `${frequent.count} past ${capitalise(key)} payments use this category`,
      }
    }
  }

  const rules = input.type === 'income' ? incomeRules : expenseRules
  const merchantHit = keywordMatch(input.merchant, rules)
  if (merchantHit !== undefined) {
    return { categoryId: merchantHit.categoryId, confidence: 0.85, reason: `Merchant matches “${merchantHit.keyword}”` }
  }
  const noteHit = input.note !== undefined && input.note.length > 0 ? keywordMatch(input.note, rules) : undefined
  if (noteHit !== undefined) {
    return { categoryId: noteHit.categoryId, confidence: 0.7, reason: `Description mentions “${noteHit.keyword}”` }
  }

  if (input.type === 'income') {
    if (input.source === 'sms' || input.source === 'bank') {
      return { categoryId: 'gift_received', confidence: 0.35, reason: 'Incoming transfer with no other signal' }
    }
    return { categoryId: 'other_income', confidence: 0.3, reason: 'No matching merchant or keyword' }
  }
  return undefined
}
