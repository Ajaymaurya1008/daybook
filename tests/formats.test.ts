import { describe, expect, test } from 'bun:test'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { csvField, detectStatementColumns, merchantFromNarration, parseCsv, parseStatementAmount, parseStatementDate, readStatement, toCsv } from '../src/lib/csv'
import { createPdf, toPdfText } from '../src/lib/pdf'
import { crc32, createXlsx, createZip, utf8 } from '../src/lib/zip'

describe('csv', () => {
  test('parses quotes, escaped quotes, CRLF and newlines inside quotes', () => {
    const rows = parseCsv('﻿a,"b, c","say ""hi"""\r\n1,"two\nlines",3\r\n\r\n')
    expect(rows).toEqual([
      ['a', 'b, c', 'say "hi"'],
      ['1', 'two\nlines', '3'],
    ])
  })

  test('round-trips through toCsv', () => {
    const rows = [['Swiggy, Bandra', 'He said "ok"', 'multi\nline', '450.5']]
    expect(parseCsv(toCsv(rows))).toEqual(rows)
  })

  test('guards against formula injection but keeps negative numbers', () => {
    expect(csvField('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`)
    expect(csvField('@sum')).toBe("'@sum")
    expect(csvField('-450.00')).toBe('-450.00')
    expect(csvField(null)).toBe('')
  })

  test('reads Indian statement dates day-first', () => {
    const expectDay = (raw: string, y: number, m: number, d: number) => {
      const value = parseStatementDate(raw)
      expect(value).toBeDefined()
      const date = new Date(value!)
      expect([date.getFullYear(), date.getMonth(), date.getDate()]).toEqual([y, m, d])
    }
    expectDay('05/12/2026', 2026, 11, 5)
    expectDay('05-12-26', 2026, 11, 5)
    expectDay('2026-12-05', 2026, 11, 5)
    expectDay('05 Dec 2026', 2026, 11, 5)
    expectDay('5-Sept-26', 2026, 8, 5)
    expect(parseStatementDate('31/02/2026')).toBeUndefined()
    expect(parseStatementDate('Opening balance')).toBeUndefined()
  })

  test('reads statement amounts', () => {
    expect(parseStatementAmount('1,23,456.50')).toBe(123456.5)
    expect(parseStatementAmount('(450.00)')).toBe(-450)
    expect(parseStatementAmount('450.00 Dr')).toBe(-450)
    expect(parseStatementAmount('₹ 99')).toBe(99)
    expect(parseStatementAmount('')).toBeUndefined()
    expect(parseStatementAmount('--')).toBeUndefined()
  })

  test('finds the header row below account details and maps debit/credit', () => {
    const rows = parseCsv(
      [
        'Account Statement,,,,',
        'Account No,XXXX1234,,,',
        'Date,Narration,Chq./Ref.No.,Withdrawal Amt.,Deposit Amt.',
        '01/12/2026,UPI/DR/412345678901/SWIGGY/YESB/swiggy@ybl/Food,412345678901,450.00,',
        '02/12/2026,NEFT/N123/ACME CORP/SALARY,N123,,85000.00',
        'Closing balance,,,,',
      ].join('\n'),
    )
    const detected = detectStatementColumns(rows)
    expect(detected?.headerRow).toBe(2)
    const { lines, skipped } = readStatement(rows, detected!.headerRow, detected!.columns)
    expect(lines.map((line) => [line.amount, merchantFromNarration(line.description)])).toEqual([
      [-450, 'Swiggy'],
      [85000, 'Acme Corp'],
    ])
    expect(skipped).toEqual([{ row: 6, reason: 'No readable date' }])
  })

  test('uses a type column when there is a single amount column', () => {
    const rows = [
      ['Txn Date', 'Description', 'Amount', 'Dr/Cr'],
      ['03/12/2026', 'POS 4321XXXX DMART MUMBAI', '1,240.00', 'DR'],
      ['04/12/2026', 'Refund', '99', 'CR'],
    ]
    const detected = detectStatementColumns(rows)!
    const { lines } = readStatement(rows, detected.headerRow, detected.columns)
    expect(lines.map((line) => line.amount)).toEqual([-1240, 99])
    expect(merchantFromNarration('POS 4321XXXX DMART MUMBAI')).toBe('Dmart')
  })
})

describe('zip and xlsx', () => {
  test('crc32 and utf8 match known values', () => {
    expect(crc32(utf8('123456789'))).toBe(0xcbf43926)
    expect(Array.from(utf8('₹'))).toEqual([0xe2, 0x82, 0xb9])
    expect(Array.from(utf8('😀'))).toEqual([0xf0, 0x9f, 0x98, 0x80])
  })

  const dir = mkdtempSync(join(tmpdir(), 'daybook-test-'))
  const hasUnzip = (() => {
    try {
      execFileSync('unzip', ['-v'], { stdio: 'ignore' })
      return true
    } catch {
      return false
    }
  })()

  test.if(hasUnzip)('zip archives pass an integrity check', () => {
    const path = join(dir, 'test.zip')
    writeFileSync(path, createZip([{ name: 'a.txt', data: utf8('hello ₹') }, { name: 'dir/b.txt', data: utf8('world') }]))
    expect(execFileSync('unzip', ['-tq', path]).toString()).toContain('No errors')
    expect(execFileSync('unzip', ['-p', path, 'a.txt']).toString()).toBe('hello ₹')
  })

  test.if(hasUnzip)('xlsx contains the expected parts and escaped cells', () => {
    const path = join(dir, 'test.xlsx')
    writeFileSync(path, createXlsx([{ name: 'Transactions', rows: [['Date', 'Merchant', 'Amount'], ['2026-12-01', 'A & B <Ltd>', -450.5]], widths: [12, 30, 12] }]))
    const list = execFileSync('unzip', ['-Z1', path]).toString().trim().split('\n')
    expect(list).toEqual(['[Content_Types].xml', '_rels/.rels', 'xl/workbook.xml', 'xl/_rels/workbook.xml.rels', 'xl/styles.xml', 'xl/worksheets/sheet1.xml'])
    const sheet = execFileSync('unzip', ['-p', path, 'xl/worksheets/sheet1.xml']).toString()
    expect(sheet).toContain('A &amp; B &lt;Ltd&gt;')
    expect(sheet).toContain('<c r="C2"><v>-450.5</v></c>')
  })
})

describe('pdf', () => {
  test('reduces text to ASCII', () => {
    expect(toPdfText('₹1,200 – “Swiggy” • 2×')).toBe('Rs. 1,200 - "Swiggy" * 2x')
  })

  test('paginates and writes a valid cross-reference table', () => {
    const rows = Array.from({ length: 120 }, (_, index) => [`2026-12-${String((index % 28) + 1).padStart(2, '0')}`, `Merchant (${index})`, `Rs. ${index * 10}`])
    const pdf = createPdf({
      title: 'Daybook statement',
      subtitle: '1 Dec - 31 Dec 2026',
      summary: [['Spent', '₹12,000'], ['Earned', '₹85,000']],
      columns: [{ header: 'Date', width: 90 }, { header: 'Merchant', width: 300 }, { header: 'Amount', width: 125, align: 'right' }],
      rows,
      footer: 'Generated by Daybook',
    })
    expect(pdf.startsWith('%PDF-1.4')).toBe(true)
    expect(/^[\x09\x0a\x0d\x20-\x7e]*$/.test(pdf)).toBe(true)
    const pageCount = Number(pdf.match(/\/Count (\d+)/)![1])
    expect(pageCount).toBeGreaterThan(1)
    expect(pdf).toContain(`Page ${pageCount} of ${pageCount}`)
    expect(pdf).toContain('Merchant \\(119\\)')

    // Every xref offset must point at the start of its object.
    const xrefAt = Number(pdf.match(/startxref\n(\d+)/)![1])
    expect(pdf.slice(xrefAt, xrefAt + 4)).toBe('xref')
    const offsets = pdf
      .slice(xrefAt)
      .split('\n')
      .filter((line) => / 00000 n $/.test(line))
      .map((line) => Number(line.slice(0, 10)))
    offsets.forEach((offset, index) => expect(pdf.slice(offset, offset + `${index + 1} 0 obj`.length)).toBe(`${index + 1} 0 obj`))

    // Stream lengths must match the stream bodies.
    for (const match of pdf.matchAll(/<< \/Length (\d+) >>\nstream\n/g)) {
      const start = match.index! + match[0].length
      expect(pdf.slice(start + Number(match[1]), start + Number(match[1]) + 10)).toBe('\nendstream')
    }
  })
})

describe('base64', () => {
  test('matches the platform encoder', async () => {
    const { toBase64 } = await import('../src/lib/base64')
    for (const text of ['', 'f', 'fo', 'foo', 'foob', 'fooba', 'foobar', '₹ Daybook 😀']) {
      const bytes = utf8(text)
      expect(toBase64(bytes)).toBe(Buffer.from(bytes).toString('base64'))
    }
    const random = Uint8Array.from({ length: 20000 }, (_, index) => (index * 7919) % 256)
    expect(toBase64(random)).toBe(Buffer.from(random).toString('base64'))
  })
})
