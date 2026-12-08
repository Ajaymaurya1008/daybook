/** RFC 4180 CSV. Handles quoted fields, escaped quotes, CRLF and newlines inside quotes. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false
  const input = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text
  for (let index = 0; index < input.length; index++) {
    const char = input[index]
    if (quoted) {
      if (char === '"') {
        if (input[index + 1] === '"') {
          field += '"'
          index++
        } else quoted = false
      } else field += char
      continue
    }
    if (char === '"') quoted = true
    else if (char === ',') {
      row.push(field)
      field = ''
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && input[index + 1] === '\n') index++
      row.push(field)
      if (row.some((value) => value.trim().length > 0)) rows.push(row)
      row = []
      field = ''
    } else field += char
  }
  row.push(field)
  if (row.some((value) => value.trim().length > 0)) rows.push(row)
  return rows
}

export function csvField(value: string | number | boolean | null | undefined): string {
  const text = value === null || value === undefined ? '' : String(value)
  // Prefix formula-like text so spreadsheets do not execute it (CSV injection).
  const safe = /^[=+\-@\t\r]/.test(text) && !/^-?\d/.test(text) ? `'${text}` : text
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe
}

export function toCsv(rows: (string | number | boolean | null | undefined)[][]): string {
  return rows.map((row) => row.map(csvField).join(',')).join('\r\n') + '\r\n'
}

const months: Record<string, number> = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, sept: 8, oct: 9, nov: 10, dec: 11 }

/**
 * Reads the date formats Indian bank statements use: 05/12/2026, 05-12-26, 2026-12-05,
 * 05 Dec 2026, 05-Dec-26. Day-first is assumed for numeric dates, as Indian banks print them.
 * Returns local-midday time so the transaction lands on the right calendar day.
 */
export function parseStatementDate(raw: string): number | undefined {
  const text = raw.trim().toLowerCase()
  let match = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/)
  if (match !== null) return build(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
  match = text.match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2,4})/)
  if (match !== null) return build(year(match[3]!), Number(match[2]) - 1, Number(match[1]))
  match = text.match(/^(\d{1,2})[\s\-/]([a-z]{3,4})[a-z]*[\s\-/,]+(\d{2,4})/)
  if (match !== null && months[match[2]!] !== undefined) return build(year(match[3]!), months[match[2]!]!, Number(match[1]))
  return undefined
}

function year(text: string): number {
  const value = Number(text)
  return text.length === 2 ? 2000 + value : value
}

function build(fullYear: number, month: number, day: number): number | undefined {
  if (month < 0 || month > 11 || day < 1 || day > 31) return undefined
  const date = new Date(fullYear, month, day, 12, 0, 0, 0)
  return date.getMonth() === month ? date.getTime() : undefined
}

/** Parses amounts like "1,23,456.50", "(450.00)", "450.00 Dr" or "₹ 99". Returns rupees, signed. */
export function parseStatementAmount(raw: string): number | undefined {
  const text = raw.trim()
  if (text.length === 0) return undefined
  const negative = /^\(.*\)$/.test(text) || /^-/.test(text) || /\bdr\.?$/i.test(text)
  const digits = text.replace(/[^\d.]/g, '')
  if (digits.length === 0 || !/\d/.test(digits)) return undefined
  const value = Number(digits)
  if (!Number.isFinite(value)) return undefined
  return negative ? -value : value
}

export interface StatementColumns {
  date: number
  description: number
  amount?: number
  debit?: number
  credit?: number
  type?: number
  reference?: number
}

const headerPatterns: [keyof StatementColumns, RegExp][] = [
  ['date', /^(txn |transaction |value |posting )?date$|^date$/],
  ['description', /narration|description|particulars|remarks|details|merchant|payee/],
  ['debit', /debit|withdrawal|^dr$|paid out|money out/],
  ['credit', /credit|deposit|^cr$|paid in|money in/],
  ['amount', /^amount|amount \(inr\)|^amt/],
  ['type', /^(type|dr\/cr|cr\/dr)$/],
  ['reference', /ref|chq|cheque|utr/],
]

/** Finds the header row (banks often put account details above it) and maps known columns. */
export function detectStatementColumns(rows: string[][]): { headerRow: number; columns: StatementColumns } | undefined {
  for (let rowIndex = 0; rowIndex < Math.min(rows.length, 25); rowIndex++) {
    const header = rows[rowIndex]!.map((cell) => cell.trim().toLowerCase())
    const found: Partial<StatementColumns> = {}
    header.forEach((cell, column) => {
      for (const [key, pattern] of headerPatterns) {
        if (found[key] === undefined && pattern.test(cell)) {
          found[key] = column
          break
        }
      }
    })
    if (found.date !== undefined && found.description !== undefined && (found.amount !== undefined || found.debit !== undefined || found.credit !== undefined)) {
      return { headerRow: rowIndex, columns: found as StatementColumns }
    }
  }
  return undefined
}

export interface StatementLine {
  row: number
  occurredAt: number
  description: string
  /** Rupees. Positive is money in, negative is money out. */
  amount: number
  reference: string
}

/** Turns statement rows into signed lines. Rows that fail to parse are reported, not dropped silently. */
export function readStatement(rows: string[][], headerRow: number, columns: StatementColumns): { lines: StatementLine[]; skipped: { row: number; reason: string }[] } {
  const lines: StatementLine[] = []
  const skipped: { row: number; reason: string }[] = []
  for (let index = headerRow + 1; index < rows.length; index++) {
    const cells = rows[index]!
    const occurredAt = parseStatementDate(cells[columns.date] ?? '')
    if (occurredAt === undefined) {
      skipped.push({ row: index + 1, reason: 'No readable date' })
      continue
    }
    let amount: number | undefined
    if (columns.debit !== undefined || columns.credit !== undefined) {
      const debit = parseStatementAmount(cells[columns.debit ?? -1] ?? '')
      const credit = parseStatementAmount(cells[columns.credit ?? -1] ?? '')
      if (debit !== undefined && Math.abs(debit) > 0) amount = -Math.abs(debit)
      else if (credit !== undefined && Math.abs(credit) > 0) amount = Math.abs(credit)
    }
    if (amount === undefined && columns.amount !== undefined) {
      amount = parseStatementAmount(cells[columns.amount] ?? '')
      const kind = (cells[columns.type ?? -1] ?? '').trim().toLowerCase()
      if (amount !== undefined && (kind === 'dr' || kind === 'debit')) amount = -Math.abs(amount)
      else if (amount !== undefined && (kind === 'cr' || kind === 'credit')) amount = Math.abs(amount)
    }
    if (amount === undefined || amount === 0) {
      skipped.push({ row: index + 1, reason: 'No amount' })
      continue
    }
    lines.push({ row: index + 1, occurredAt, description: (cells[columns.description] ?? '').trim(), amount, reference: (cells[columns.reference ?? -1] ?? '').trim() })
  }
  return { lines, skipped }
}

/**
 * Pulls a readable merchant out of a bank narration such as
 * "UPI/DR/412345678901/SWIGGY/YESB/swiggy@ybl/Food" or "POS 4321XXXX DMART MUMBAI".
 */
export function merchantFromNarration(narration: string): string {
  const text = narration.trim()
  const upi = text.match(/^UPI[/-](?:DR|CR|P2M|P2A)?[/-]?\d*[/-]([^/]+)/i)
  if (upi !== null && upi[1] !== undefined && !/^\d+$/.test(upi[1])) return titleCase(upi[1])
  const pos = text.match(/^(?:POS|ECOM|PCD|VIN)\s+[\dX*]+\s+(.+?)(?:\s{2,}|\s+[A-Z]{3,}$|$)/i)
  if (pos !== null && pos[1] !== undefined) return titleCase(pos[1])
  const neft = text.match(/^(?:NEFT|IMPS|RTGS)[/-][^/-]*[/-]([^/-]+)/i)
  if (neft !== null && neft[1] !== undefined && !/^\d+$/.test(neft[1])) return titleCase(neft[1])
  return titleCase(text.replace(/\s+/g, ' ').slice(0, 40))
}

function titleCase(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/\b([a-z])/g, (letter) => letter.toUpperCase())
}
