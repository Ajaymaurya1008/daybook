import { parseStatementDate } from '../lib/csv'
import { toPaise, type Paise } from './money'

/**
 * Extracts structured fields from OCR lines of an Indian bill, receipt or invoice. Each field is
 * optional: the confirmation screen shows what was found, marks what was not, and the user can
 * correct everything before saving.
 */
export interface BillFields {
  merchant?: string
  total?: Paise
  /** How the total was chosen, shown to the user so they can judge it. */
  totalReason?: string
  invoiceNumber?: string
  billDate?: number
  dueDate?: number
  tax?: Paise
  gstin?: string
  lineItems: { description: string; amount: Paise }[]
}

const moneyPattern = /(?:₹|rs\.?|inr)?\s*(-?\d{1,3}(?:,\d{2,3})+(?:\.\d{1,2})?|-?\d+\.\d{1,2}|(?<=(?:₹|rs\.?|inr)\s*)\d+)\b/gi

/** Amounts on a line, ignoring dates, phone numbers, GSTINs and percentages. */
export function amountsIn(line: string): number[] {
  const cleaned = line
    .replace(/\b\d{1,2}[/-]\d{1,2}[/-]\d{2,4}\b/g, ' ')
    .replace(/\b\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]\b/gi, ' ')
    .replace(/\b\d+(\.\d+)?\s*%/g, ' ')
    .replace(/\+?\b\d{10,}\b/g, ' ')
  const values: number[] = []
  for (const match of cleaned.matchAll(moneyPattern)) {
    const value = Number((match[1] ?? '').replace(/,/g, ''))
    if (Number.isFinite(value) && Math.abs(value) < 1e8) values.push(value)
  }
  return values
}

const totalLabels: [RegExp, number][] = [
  [/\b(grand\s*total|total\s*amount\s*payable|net\s*payable|amount\s*payable|total\s*payable)\b/i, 5],
  [/\b(net\s*amount|bill\s*amount|invoice\s*(total|amount)|total\s*due|amount\s*due|total\s*amount|total\s*value)\b/i, 4],
  [/\b(total|amount\s*paid|paid|balance\s*due)\b/i, 2],
]
const notTotal = /\b(sub\s*-?\s*total|total\s*(qty|quantity|items?|savings?|discount|tax|gst)|savings|you\s*saved|round(ed)?\s*off|tendered|change)\b/i
const taxLine = /\b(c\s*gst|s\s*gst|u\s*gst|i\s*gst|gst|vat|cess|service\s*tax|total\s*tax|tax\s*amount)\b/i
const headerWords = /\b(tax\s*invoice|invoice|receipt|bill\s*of\s*supply|cash\s*memo|estimate|original|duplicate|copy|welcome|thank|gstin|fssai|cin|phone|ph\.?|tel|mob|email|www\.|http|address|date|time|table|order|token|cashier|bill\s*no)\b/i

function money(value: number): Paise {
  return toPaise(Math.abs(value))
}

function findTotal(lines: string[]): { total?: Paise; reason?: string } {
  let best: { score: number; value: number; index: number } | undefined
  lines.forEach((line, index) => {
    if (notTotal.test(line)) return
    for (const [pattern, weight] of totalLabels) {
      if (!pattern.test(line)) continue
      // The amount is on the label's line, or the next line when the OCR splits columns.
      const values = amountsIn(line)
      const value = values.length > 0 ? values[values.length - 1] : amountsIn(lines[index + 1] ?? '')[0]
      if (value === undefined || value <= 0) continue
      // Later totals usually win (subtotals come first); stronger labels win outright.
      const score = weight * 1000 + index
      if (best === undefined || score > best.score) best = { score, value, index }
      return
    }
  })
  if (best !== undefined) return { total: money(best.value), reason: `Labelled “${lines[best.index]!.trim().slice(0, 40)}”` }
  const all = lines.flatMap(amountsIn).filter((value) => value > 0)
  if (all.length === 0) return {}
  return { total: money(Math.max(...all)), reason: 'Largest amount on the bill (no total label found)' }
}

function findTax(lines: string[]): Paise | undefined {
  const explicit = lines.find((line) => /\b(total\s*tax|tax\s*amount|total\s*gst)\b/i.test(line))
  if (explicit !== undefined) {
    const value = amountsIn(explicit).pop()
    if (value !== undefined) return money(value)
  }
  let sum = 0
  for (const line of lines) {
    if (!taxLine.test(line) || /\bgstin\b/i.test(line) || /\b(incl|inclusive)\b/i.test(line)) continue
    const value = amountsIn(line).pop()
    if (value !== undefined && value > 0) sum += value
  }
  return sum > 0 ? money(sum) : undefined
}

function findMerchant(lines: string[]): string | undefined {
  for (const raw of lines.slice(0, 6)) {
    const line = raw.trim()
    const letters = line.replace(/[^a-z]/gi, '').length
    if (letters < 3 || letters / line.length < 0.6 || headerWords.test(line) || amountsIn(line).length > 0) continue
    const words = line.split(/\s+/)
    if (words.length > 6) continue
    return line
      .toLowerCase()
      .replace(/\b([a-z])/g, (letter) => letter.toUpperCase())
      .slice(0, 40)
  }
  return undefined
}

function findDates(lines: string[]): { billDate?: number; dueDate?: number } {
  const datePattern = /\b(\d{4}-\d{1,2}-\d{1,2}|\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}|\d{1,2}[\s-][A-Za-z]{3,9}[\s-,]+\d{2,4})\b/
  let billDate: number | undefined
  let dueDate: number | undefined
  lines.forEach((line, index) => {
    const match = line.match(datePattern) ?? (/\bdue\b/i.test(line) ? (lines[index + 1] ?? '').match(datePattern) : null)
    if (match === null) return
    const value = parseStatementDate(match[1]!.replace(/\./g, '/'))
    if (value === undefined) return
    if (/\b(due|pay\s*by|last\s*date)\b/i.test(line)) {
      if (dueDate === undefined) dueDate = value
    } else if (billDate === undefined) billDate = value
  })
  return { billDate, dueDate }
}

function findInvoiceNumber(lines: string[]): string | undefined {
  for (const line of lines) {
    const match = line.match(/\b(?:invoice|inv|bill|receipt|order|txn)\s*(?:no\.?|number|num|#|id)\s*[:#.-]?\s*([A-Z0-9][A-Z0-9/-]{2,24})/i)
    if (match?.[1] !== undefined && /\d/.test(match[1])) return match[1]
  }
  return undefined
}

function findLineItems(lines: string[], total: Paise | undefined): { description: string; amount: Paise }[] {
  const items: { description: string; amount: Paise }[] = []
  for (const line of lines) {
    if (taxLine.test(line) || notTotal.test(line) || totalLabels.some(([pattern]) => pattern.test(line)) || headerWords.test(line)) continue
    const values = amountsIn(line)
    if (values.length === 0) continue
    const description = line
      .replace(moneyPattern, ' ')
      .replace(/\b\d+(\.\d+)?\s*(x|nos?|pcs?|qty|kg|g|ml|l)\b/gi, ' ')
      .replace(/\s+/g, ' ')
      // A bare quantity column ("Cold Coffee 1") is not part of the name.
      .trim()
      .replace(/(\s+\d+(\.\d+)?)+$/, '')
      .trim()
    if (description.replace(/[^a-z]/gi, '').length < 3) continue
    const amount = money(values[values.length - 1]!)
    if (amount === 0 || (total !== undefined && amount > total)) continue
    items.push({ description: description.slice(0, 48), amount })
    if (items.length >= 30) break
  }
  return items
}

export function parseBill(lines: string[]): BillFields {
  // OCR often reads spaces in monospaced receipts as underscores ("Sub_Total").
  const clean = lines.map((line) => line.replace(/_/g, ' ').replace(/\s+/g, ' ').trim()).filter((line) => line.length > 0)
  // Recognisers join text on the same printed row with wide gaps; the shop name is the first column.
  const firstColumns = lines.map((line) => line.replace(/_/g, ' ').split(/\s{3,}/)[0]!.trim()).filter((line) => line.length > 0)
  const { total, reason } = findTotal(clean)
  const gstin = clean.join(' ').match(/\b\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]\b/)?.[0]
  const { billDate, dueDate } = findDates(clean)
  return {
    merchant: findMerchant(firstColumns),
    total,
    totalReason: reason,
    invoiceNumber: findInvoiceNumber(clean),
    billDate,
    dueDate,
    tax: findTax(clean),
    gstin,
    lineItems: findLineItems(clean, total),
  }
}
