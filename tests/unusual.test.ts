import { describe, expect, test } from 'bun:test'
import { judgeExpense } from '../src/domain/unusual'

const rupees = (values: number[]) => values.map((value) => value * 100)

describe('unusual spending', () => {
  test('flags an expense far above the usual for the category', () => {
    const verdict = judgeExpense(4800_00, rupees([350, 420, 280, 510, 390, 460, 300]))
    expect(verdict.unusual).toBe(true)
    expect(verdict.typical).toBe(390_00)
  })

  test('needs enough history and a meaningful amount', () => {
    expect(judgeExpense(4800_00, rupees([350, 420, 280])).unusual).toBe(false)
    expect(judgeExpense(900_00, rupees([100, 120, 90, 110, 95])).unusual).toBe(false)
  })

  test('does not flag amounts the user has paid before', () => {
    expect(judgeExpense(5000_00, rupees([400, 450, 380, 420, 5200, 410])).unusual).toBe(false)
  })
})
