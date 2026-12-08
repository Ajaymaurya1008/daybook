/**
 * Money is stored and computed as integer minor units (paise for INR) so totals never drift.
 * Formatting is implemented here instead of relying on Intl, which keeps output identical on
 * both platforms and fast enough to run inside list cells.
 */
export type Paise = number

export interface CurrencyInfo {
  code: string
  symbol: string
  /** `indian` groups as 1,23,45,678. `western` groups as 12,345,678. */
  grouping: 'indian' | 'western'
  name: string
}

export const currencies: CurrencyInfo[] = [
  { code: 'INR', symbol: '₹', grouping: 'indian', name: 'Indian Rupee' },
  { code: 'USD', symbol: '$', grouping: 'western', name: 'US Dollar' },
  { code: 'EUR', symbol: '€', grouping: 'western', name: 'Euro' },
  { code: 'GBP', symbol: '£', grouping: 'western', name: 'British Pound' },
  { code: 'AED', symbol: 'AED ', grouping: 'western', name: 'UAE Dirham' },
  { code: 'SGD', symbol: 'S$', grouping: 'western', name: 'Singapore Dollar' },
]

let activeCurrency: CurrencyInfo = currencies[0]!

export function setActiveCurrency(code: string): void {
  activeCurrency = currencies.find((currency) => currency.code === code) ?? currencies[0]!
}

export function getActiveCurrency(): CurrencyInfo {
  return activeCurrency
}

export function toPaise(rupees: number): Paise {
  return Math.round(rupees * 100)
}

export function fromPaise(paise: Paise): number {
  return paise / 100
}

function groupDigits(integer: string, grouping: CurrencyInfo['grouping']): string {
  if (integer.length <= 3) return integer
  if (grouping === 'western') {
    return integer.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  }
  const lastThree = integer.slice(-3)
  const rest = integer.slice(0, -3)
  return `${rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',')},${lastThree}`
}

/** Formats a whole count with the active currency's digit grouping, for example 12,34,567. */
export function formatCount(value: number): string {
  const rounded = Math.round(value)
  const digits = groupDigits(String(Math.abs(rounded)), getActiveCurrency().grouping)
  return rounded < 0 ? `-${digits}` : digits
}

export interface FormatOptions {
  /** Show paise. Defaults to showing them only when non-zero. */
  decimals?: 'auto' | 'always' | 'never'
  /** Prefix positive values with +. */
  signed?: boolean
  /** Omit the currency symbol. */
  bare?: boolean
}

/** Formats paise as currency, for example 123456789 → ₹12,34,567.89. */
export function formatMoney(paise: Paise, options: FormatOptions = {}): string {
  const { decimals = 'auto', signed = false, bare = false } = options
  const negative = paise < 0
  const absolute = Math.abs(Math.round(paise))
  const integer = Math.floor(absolute / 100).toString()
  const fraction = absolute % 100
  let text = groupDigits(integer, activeCurrency.grouping)
  const showFraction = decimals === 'always' || (decimals === 'auto' && fraction !== 0)
  if (showFraction) text += `.${fraction.toString().padStart(2, '0')}`
  const symbol = bare ? '' : activeCurrency.symbol
  const sign = negative ? '−' : signed && paise > 0 ? '+' : ''
  return `${sign}${symbol}${text}`
}

/** Splits a formatted amount so the paise can be drawn smaller than the rupees. */
export function splitMoney(paise: Paise): { whole: string; fraction: string } {
  const absolute = Math.abs(Math.round(paise))
  const integer = Math.floor(absolute / 100).toString()
  const fraction = (absolute % 100).toString().padStart(2, '0')
  const sign = paise < 0 ? '−' : ''
  return { whole: `${sign}${activeCurrency.symbol}${groupDigits(integer, activeCurrency.grouping)}`, fraction: `.${fraction}` }
}

/** Short form for chart axes and tight spaces: ₹950, ₹12.4K, ₹3.2L, ₹1.1Cr. */
export function formatCompact(paise: Paise): string {
  const rupees = Math.abs(paise) / 100
  const sign = paise < 0 ? '−' : ''
  const symbol = activeCurrency.symbol
  const trim = (value: number) => (value >= 100 ? Math.round(value).toString() : value.toFixed(1).replace(/\.0$/, ''))
  if (activeCurrency.grouping === 'indian') {
    if (rupees >= 1e7) return `${sign}${symbol}${trim(rupees / 1e7)}Cr`
    if (rupees >= 1e5) return `${sign}${symbol}${trim(rupees / 1e5)}L`
  } else if (rupees >= 1e6) {
    return `${sign}${symbol}${trim(rupees / 1e6)}M`
  }
  if (rupees >= 1e3) return `${sign}${symbol}${trim(rupees / 1e3)}K`
  return `${sign}${symbol}${Math.round(rupees)}`
}

/**
 * Parses user-entered amounts such as "1,250.5", "₹ 1.2k", "15k" or "2 lakh" into paise.
 * Returns undefined when no amount can be read.
 */
export function parseAmount(input: string): Paise | undefined {
  const text = input.toLowerCase().replace(/[₹,\s]|rs\.?|inr|rupees?/g, '')
  const match = text.match(/^(\d+(?:\.\d+)?)(k|thousand|l|lakh|lakhs|lac|cr|crore|crores)?$/)
  if (match === null) return undefined
  let value = Number(match[1])
  const unit = match[2]
  if (unit === 'k' || unit === 'thousand') value *= 1e3
  else if (unit === 'l' || unit === 'lakh' || unit === 'lakhs' || unit === 'lac') value *= 1e5
  else if (unit === 'cr' || unit === 'crore' || unit === 'crores') value *= 1e7
  if (!Number.isFinite(value)) return undefined
  return toPaise(value)
}

export function percent(value: number, digits = 0): string {
  if (!Number.isFinite(value)) return '—'
  return `${(value * 100).toFixed(digits)}%`
}
