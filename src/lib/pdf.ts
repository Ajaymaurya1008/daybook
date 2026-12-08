/**
 * A small PDF 1.4 writer for tabular statements. It uses the built-in Helvetica fonts, which
 * cover Latin-1 only, so text is reduced to ASCII ("₹" becomes "Rs."). Output is pure ASCII,
 * which keeps byte offsets in the cross-reference table equal to string offsets.
 */

export interface PdfTable {
  title: string
  subtitle: string
  summary: [string, string][]
  columns: { header: string; width: number; align?: 'left' | 'right' }[]
  rows: string[][]
  footer: string
}

const PAGE_WIDTH = 595
const PAGE_HEIGHT = 842
const MARGIN = 40
const ROW_HEIGHT = 16

export function toPdfText(text: string): string {
  return text
    .replace(/₹\s?/g, 'Rs. ')
    .replace(/[–—]/g, '-')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/•/g, '*')
    .replace(/×/g, 'x')
    .replace(/[^\x20-\x7e]/g, '?')
}

function escape(text: string): string {
  return toPdfText(text).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)')
}

/** Rough Helvetica width estimate, enough for truncation and right alignment. */
function textWidth(text: string, size: number): number {
  let units = 0
  for (const char of text) units += /[il.,:;'!|]/.test(char) ? 280 : /[mwMW]/.test(char) ? 830 : /[A-Z0-9]/.test(char) ? 640 : 520
  return (units / 1000) * size
}

function fit(text: string, width: number, size: number): string {
  if (textWidth(text, size) <= width) return text
  let result = text
  while (result.length > 1 && textWidth(`${result}...`, size) > width) result = result.slice(0, -1)
  return `${result}...`
}

export function createPdf(table: PdfTable): string {
  const pages: string[] = []
  const tableTop = PAGE_HEIGHT - MARGIN - 110
  const rowsPerFirstPage = Math.floor((tableTop - MARGIN - 30) / ROW_HEIGHT)
  const rowsPerPage = Math.floor((PAGE_HEIGHT - MARGIN * 2 - 50) / ROW_HEIGHT)
  let index = 0
  let pageNumber = 0
  const totalPages = Math.max(1, 1 + Math.ceil(Math.max(0, table.rows.length - rowsPerFirstPage) / rowsPerPage))
  do {
    const ops: string[] = []
    const text = (x: number, y: number, value: string, size = 9, bold = false) => ops.push(`BT /${bold ? 'F2' : 'F1'} ${size} Tf ${x.toFixed(1)} ${y.toFixed(1)} Td (${escape(value)}) Tj ET`)
    let y: number
    if (pageNumber === 0) {
      text(MARGIN, PAGE_HEIGHT - MARGIN - 10, table.title, 18, true)
      text(MARGIN, PAGE_HEIGHT - MARGIN - 30, table.subtitle, 10)
      let x = MARGIN
      for (const [label, value] of table.summary) {
        text(x, PAGE_HEIGHT - MARGIN - 62, label, 8)
        text(x, PAGE_HEIGHT - MARGIN - 78, value, 12, true)
        x += (PAGE_WIDTH - MARGIN * 2) / table.summary.length
      }
      y = tableTop
    } else y = PAGE_HEIGHT - MARGIN - 10
    // Header row.
    ops.push(`0.93 0.93 0.95 rg ${MARGIN} ${y - 5} ${PAGE_WIDTH - MARGIN * 2} ${ROW_HEIGHT} re f 0 0 0 rg`)
    let x = MARGIN + 4
    for (const column of table.columns) {
      const header = fit(column.header, column.width - 8, 8)
      text(column.align === 'right' ? x + column.width - 8 - textWidth(header, 8) : x, y, header, 8, true)
      x += column.width
    }
    y -= ROW_HEIGHT
    const capacity = pageNumber === 0 ? rowsPerFirstPage : rowsPerPage
    for (let count = 0; count < capacity && index < table.rows.length; count++, index++) {
      const row = table.rows[index]!
      if (count % 2 === 1) ops.push(`0.97 0.97 0.98 rg ${MARGIN} ${y - 5} ${PAGE_WIDTH - MARGIN * 2} ${ROW_HEIGHT} re f 0 0 0 rg`)
      x = MARGIN + 4
      table.columns.forEach((column, columnIndex) => {
        const value = fit(toPdfText(row[columnIndex] ?? ''), column.width - 8, 8.5)
        text(column.align === 'right' ? x + column.width - 8 - textWidth(value, 8.5) : x, y, value, 8.5)
        x += column.width
      })
      y -= ROW_HEIGHT
    }
    text(MARGIN, MARGIN - 15, table.footer, 7)
    text(PAGE_WIDTH - MARGIN - 50, MARGIN - 15, `Page ${pageNumber + 1} of ${totalPages}`, 7)
    pages.push(ops.join('\n'))
    pageNumber++
  } while (index < table.rows.length)

  const objects: string[] = []
  const add = (body: string) => {
    objects.push(body)
    return objects.length
  }
  const catalog = add('')
  const pagesObject = add('')
  const fontRegular = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>')
  const fontBold = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>')
  const pageIds: number[] = []
  for (const content of pages) {
    const stream = add(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`)
    pageIds.push(add(`<< /Type /Page /Parent ${pagesObject} 0 R /MediaBox [0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}] /Resources << /Font << /F1 ${fontRegular} 0 R /F2 ${fontBold} 0 R >> >> /Contents ${stream} 0 R >>`))
  }
  objects[catalog - 1] = `<< /Type /Catalog /Pages ${pagesObject} 0 R >>`
  objects[pagesObject - 1] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`

  let output = '%PDF-1.4\n'
  const offsets: number[] = []
  objects.forEach((body, objectIndex) => {
    offsets.push(output.length)
    output += `${objectIndex + 1} 0 obj\n${body}\nendobj\n`
  })
  const xref = output.length
  output += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')}`
  output += `trailer\n<< /Size ${objects.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return output
}
