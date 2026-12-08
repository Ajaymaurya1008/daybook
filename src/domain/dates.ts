/**
 * Calendar helpers. Timestamps are epoch milliseconds interpreted in the device's local time,
 * which is what a person means by "today" or "this month".
 */
export const DAY = 24 * 60 * 60 * 1000

const monthNames = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const monthShort = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const weekdayShort = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const weekdayLong = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

export function startOfDay(time: number): number {
  const date = new Date(time)
  date.setHours(0, 0, 0, 0)
  return date.getTime()
}

export function endOfDay(time: number): number {
  return startOfDay(time) + DAY - 1
}

export function addDays(time: number, days: number): number {
  const date = new Date(time)
  date.setDate(date.getDate() + days)
  return date.getTime()
}

/** Weeks start on Monday, matching the Indian calendar convention used in banking statements. */
export function startOfWeek(time: number): number {
  const date = new Date(startOfDay(time))
  const offset = (date.getDay() + 6) % 7
  date.setDate(date.getDate() - offset)
  return date.getTime()
}

export function startOfMonth(time: number): number {
  const date = new Date(time)
  return new Date(date.getFullYear(), date.getMonth(), 1).getTime()
}

export function endOfMonth(time: number): number {
  const date = new Date(time)
  return new Date(date.getFullYear(), date.getMonth() + 1, 1).getTime() - 1
}

export function addMonths(time: number, months: number): number {
  const date = new Date(time)
  const day = date.getDate()
  date.setDate(1)
  date.setMonth(date.getMonth() + months)
  const lastDay = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate()
  date.setDate(Math.min(day, lastDay))
  return date.getTime()
}

export function startOfYear(time: number): number {
  return new Date(new Date(time).getFullYear(), 0, 1).getTime()
}

export function daysInMonth(time: number): number {
  const date = new Date(time)
  return new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate()
}

export function isSameDay(a: number, b: number): boolean {
  return startOfDay(a) === startOfDay(b)
}

export function monthName(time: number, short = false): string {
  const index = new Date(time).getMonth()
  return (short ? monthShort : monthNames)[index]!
}

export function weekdayName(time: number, short = true): string {
  const index = new Date(time).getDay()
  return (short ? weekdayShort : weekdayLong)[index]!
}

/** "Today", "Yesterday", "Monday" within the week, otherwise "12 Mar" or "12 Mar 2025". */
export function relativeDayLabel(time: number, now = Date.now()): string {
  const day = startOfDay(time)
  const today = startOfDay(now)
  if (day === today) return 'Today'
  if (day === today - DAY || day === addDays(today, -1)) return 'Yesterday'
  if (day > today && day <= addDays(today, 1)) return 'Tomorrow'
  if (day > addDays(today, -6) && day < today) return weekdayName(time, false)
  return shortDate(time, now)
}

export function shortDate(time: number, now = Date.now()): string {
  const date = new Date(time)
  const sameYear = date.getFullYear() === new Date(now).getFullYear()
  return `${date.getDate()} ${monthShort[date.getMonth()]}${sameYear ? '' : ` ${date.getFullYear()}`}`
}

export function longDate(time: number): string {
  const date = new Date(time)
  return `${weekdayLong[date.getDay()]}, ${date.getDate()} ${monthNames[date.getMonth()]} ${date.getFullYear()}`
}

export function timeOfDay(time: number): string {
  const date = new Date(time)
  const hours = date.getHours()
  const minutes = date.getMinutes().toString().padStart(2, '0')
  const suffix = hours >= 12 ? 'PM' : 'AM'
  const twelve = hours % 12 === 0 ? 12 : hours % 12
  return `${twelve}:${minutes} ${suffix}`
}

export function monthYear(time: number): string {
  const date = new Date(time)
  return `${monthNames[date.getMonth()]} ${date.getFullYear()}`
}

/** ISO calendar date (YYYY-MM-DD) in local time, used for exports and grouping keys. */
export function isoDate(time: number): string {
  const date = new Date(time)
  const month = (date.getMonth() + 1).toString().padStart(2, '0')
  const day = date.getDate().toString().padStart(2, '0')
  return `${date.getFullYear()}-${month}-${day}`
}

export function greeting(now = Date.now()): string {
  const hour = new Date(now).getHours()
  if (hour < 5) return 'Good night'
  if (hour < 12) return 'Good morning'
  if (hour < 17) return 'Good afternoon'
  return 'Good evening'
}

export function daysBetween(from: number, to: number): number {
  return Math.round((startOfDay(to) - startOfDay(from)) / DAY)
}

export interface DateRange {
  start: number
  end: number
}

export type RangePreset = 'last7' | 'last30' | 'thisMonth' | 'lastMonth' | 'last3Months' | 'last6Months' | 'thisYear' | 'custom'

export const rangePresetLabels: Record<RangePreset, string> = {
  last7: '7D',
  last30: '30D',
  thisMonth: 'This month',
  lastMonth: 'Last month',
  last3Months: '3M',
  last6Months: '6M',
  thisYear: 'YTD',
  custom: 'Custom',
}

export function resolveRange(preset: RangePreset, now = Date.now(), custom?: DateRange): DateRange {
  const today = startOfDay(now)
  switch (preset) {
    case 'last7':
      return { start: addDays(today, -6), end: endOfDay(now) }
    case 'last30':
      return { start: addDays(today, -29), end: endOfDay(now) }
    case 'thisMonth':
      return { start: startOfMonth(now), end: endOfMonth(now) }
    case 'lastMonth': {
      const previous = addMonths(startOfMonth(now), -1)
      return { start: previous, end: endOfMonth(previous) }
    }
    case 'last3Months':
      return { start: addMonths(startOfMonth(now), -2), end: endOfDay(now) }
    case 'last6Months':
      return { start: addMonths(startOfMonth(now), -5), end: endOfDay(now) }
    case 'thisYear':
      return { start: startOfYear(now), end: endOfDay(now) }
    case 'custom':
      return custom ?? { start: startOfMonth(now), end: endOfDay(now) }
  }
}

/** The same-length window immediately before `range`, for period-over-period comparisons. */
export function previousRange(range: DateRange): DateRange {
  const length = range.end - range.start
  return { start: range.start - length - 1, end: range.start - 1 }
}

/**
 * The window to compare `range` against. A month-to-date range compares with the same days of
 * last month; anything else with the same-length window before it. Ranges are clamped to today
 * first, so a part-finished period is never compared with a whole one.
 */
export function comparisonRange(range: DateRange, now = Date.now()): { current: DateRange; previous: DateRange; label: string; phrase: string } {
  const current = { start: range.start, end: Math.min(range.end, endOfDay(now)) }
  const monthToDate = current.start === startOfMonth(current.start) && startOfMonth(current.end) === current.start
  if (monthToDate) return { current, previous: { start: addMonths(current.start, -1), end: addMonths(current.end, -1) }, label: 'vs same days last month', phrase: 'at this point last month' }
  return { current, previous: previousRange(current), label: 'vs previous period', phrase: 'in the previous period' }
}
