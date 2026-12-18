/**
 * PURE money/date parsing for statement import. Integer cents only — amounts are
 * parsed as decimal STRINGS (never through floating point) and rounded half up
 * at the cent.
 */

/**
 * Parse a statement amount ("$1,234.56", "-12.00", "(45.10)", "12.00-", "1.5")
 * into signed integer cents. Returns null for anything that isn't a plain
 * US-format number (e.g. "1.234,56", "abc", "").
 */
export function parseMoneyToCents(raw: string | null | undefined): number | null {
  if (raw === null || raw === undefined) return null
  let s = String(raw).trim()
  if (s === '') return null
  let negative = false
  if (s.startsWith('(') && s.endsWith(')')) {
    negative = true
    s = s.slice(1, -1).trim()
  }
  if (s.startsWith('-')) {
    negative = !negative
    s = s.slice(1).trim()
  } else if (s.startsWith('+')) {
    s = s.slice(1).trim()
  }
  if (s.endsWith('-')) {
    negative = !negative
    s = s.slice(0, -1).trim()
  }
  s = s
    .replace(/^\$/, '')
    .replace(/^USD\s*/i, '')
    .trim()
  if (s.startsWith('-')) {
    // "$-12.00"
    negative = !negative
    s = s.slice(1)
  }
  // Thousands separators only in groups of 3 before the decimal point.
  if (!/^(\d{1,3}(,\d{3})+|\d+)?(\.\d+)?$/.test(s) || s === '' || s === '.') return null
  const [intPart = '', fracPart = ''] = s.replace(/,/g, '').split('.')
  const whole = intPart === '' ? 0 : Number(intPart)
  const padded = `${fracPart}000`
  let cents = whole * 100 + Number(padded.slice(0, 2))
  if (Number(padded[2]) >= 5) cents += 1 // half up on the third decimal
  if (!Number.isSafeInteger(cents)) return null
  return negative && cents !== 0 ? -cents : cents
}

/** Format integer cents as "1234.56" (no symbol, no separators) — for CSV. */
export function centsToDecimal(cents: number): string {
  const sign = cents < 0 ? '-' : ''
  const abs = Math.abs(cents)
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`
}

/** Format integer cents as "$1,234.56" / "-$12.00" for display. */
export function formatMoney(cents: number): string {
  const sign = cents < 0 ? '-' : ''
  return `${sign}$${(Math.abs(cents) / 100).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  })}`
}

export type DateFormat = 'auto' | 'mdy' | 'dmy' | 'ymd'

function isRealDate(y: number, m: number, d: number): boolean {
  if (y < 1900 || y > 2200 || m < 1 || m > 12 || d < 1 || d > 31) return false
  const dt = new Date(Date.UTC(y, m - 1, d))
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d
}

function iso(y: number, m: number, d: number): string {
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}

/**
 * Parse a statement date into 'YYYY-MM-DD'. Accepts ISO (2026-12-01, with or
 * without a time), compact 20261201, and slash/dash/dot dates. `auto` reads
 * 4-digit-first as Y-M-D and otherwise assumes US M/D/Y unless the first part
 * can only be a day (> 12). Two-digit years are 20xx. Returns null if invalid.
 */
export function parseStatementDate(raw: string, format: DateFormat = 'auto'): string | null {
  const s = String(raw ?? '')
    .trim()
    .split(/[ T]/)[0]
  if (!s) return null
  const compact = /^(\d{4})(\d{2})(\d{2})$/.exec(s)
  if (compact) {
    const [y, m, d] = [Number(compact[1]), Number(compact[2]), Number(compact[3])]
    return isRealDate(y, m, d) ? iso(y, m, d) : null
  }
  const parts = s.split(/[/.-]/)
  if (parts.length !== 3 || parts.some((p) => !/^\d{1,4}$/.test(p))) return null
  const n = parts.map(Number) as [number, number, number]
  let fmt = format
  if (fmt === 'auto') {
    if (parts[0].length === 4) fmt = 'ymd'
    else if (n[0] > 12) fmt = 'dmy'
    else fmt = 'mdy'
  }
  let y: number
  let m: number
  let d: number
  if (fmt === 'ymd') [y, m, d] = n
  else if (fmt === 'dmy') [d, m, y] = n
  else [m, d, y] = n
  if (y < 100) y += 2000
  return isRealDate(y, m, d) ? iso(y, m, d) : null
}
