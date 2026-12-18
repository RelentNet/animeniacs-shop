import type { VehicleMethod } from './con-cost'

/** PURE report rollups for /admin/expenses/reports (spec §3.6). */

export interface ReportExpense {
  spentOn: string
  amountCents: number
  categoryName: string
  categorySort: number
  isFuel: boolean
  conId: string | null
  conName: string | null
  accountName: string | null
}

export interface ReportTrip {
  tenths: number
  valueCents: number | null // null = no IRS rate for the trip's year
}

export interface MonthCategoryReport {
  months: string[] // 'YYYY-MM'
  rows: Array<{ category: string; byMonth: Record<string, number>; totalCents: number }>
  monthTotals: Record<string, number>
  totalCents: number
}

function categoryOrder(expenses: ReportExpense[]): string[] {
  const sort = new Map<string, number>()
  for (const e of expenses) sort.set(e.categoryName, e.categorySort)
  return [...sort.keys()].sort(
    (a, b) => (sort.get(a) ?? 0) - (sort.get(b) ?? 0) || a.localeCompare(b)
  )
}

export function byMonthCategory(expenses: ReportExpense[]): MonthCategoryReport {
  const months = [...new Set(expenses.map((e) => e.spentOn.slice(0, 7)))].sort()
  const rows = categoryOrder(expenses).map((category) => ({
    category,
    byMonth: {} as Record<string, number>,
    totalCents: 0
  }))
  const idx = new Map(rows.map((r, i) => [r.category, i]))
  const monthTotals: Record<string, number> = {}
  let totalCents = 0
  for (const e of expenses) {
    const m = e.spentOn.slice(0, 7)
    const row = rows[idx.get(e.categoryName) ?? -1]
    if (!row) continue
    row.byMonth[m] = (row.byMonth[m] ?? 0) + e.amountCents
    row.totalCents += e.amountCents
    monthTotals[m] = (monthTotals[m] ?? 0) + e.amountCents
    totalCents += e.amountCents
  }
  return { months, rows, monthTotals, totalCents }
}

export interface GroupTotal {
  key: string | null
  label: string
  totalCents: number
  count: number
}

function groupBy(
  expenses: ReportExpense[],
  key: (e: ReportExpense) => string | null,
  label: (e: ReportExpense) => string
): GroupTotal[] {
  const map = new Map<string, GroupTotal>()
  for (const e of expenses) {
    const k = key(e)
    const mk = k ?? '∅'
    const g = map.get(mk) ?? { key: k, label: label(e), totalCents: 0, count: 0 }
    g.totalCents += e.amountCents
    g.count += 1
    map.set(mk, g)
  }
  return [...map.values()].sort((a, b) => b.totalCents - a.totalCents)
}

export function byCon(expenses: ReportExpense[]): GroupTotal[] {
  return groupBy(
    expenses,
    (e) => e.conId,
    (e) => e.conName ?? 'No con'
  )
}

export function byAccount(expenses: ReportExpense[]): GroupTotal[] {
  return groupBy(
    expenses,
    (e) => e.accountName,
    (e) => e.accountName ?? 'No account (cash / manual)'
  )
}

export interface TaxSummary {
  categories: Array<{ category: string; totalCents: number; excluded: boolean }>
  /** Deductible expense total under the current vehicle method. */
  expensesCents: number
  /** Fuel left out because the mileage rate is in use (R6). */
  fuelExcludedCents: number
  mileageTenths: number
  /** Mileage value that counts (0 under `actual`). */
  mileageCents: number
  tripsMissingRate: number
  totalCents: number
}

/**
 * Year-end summary. Under `mileage` Fuel is shown but excluded and the mileage
 * value counts; under `actual` Fuel counts and the mileage value is excluded.
 */
export function taxSummary(
  expenses: ReportExpense[],
  trips: ReportTrip[],
  vehicleMethod: VehicleMethod
): TaxSummary {
  const totals = new Map<string, { totalCents: number; excluded: boolean }>()
  let expensesCents = 0
  let fuelExcludedCents = 0
  for (const e of expenses) {
    const excluded = e.isFuel && vehicleMethod === 'mileage'
    const t = totals.get(e.categoryName) ?? { totalCents: 0, excluded }
    t.totalCents += e.amountCents
    totals.set(e.categoryName, t)
    if (excluded) fuelExcludedCents += e.amountCents
    else expensesCents += e.amountCents
  }
  let mileageTenths = 0
  let mileageValue = 0
  let tripsMissingRate = 0
  for (const t of trips) {
    mileageTenths += t.tenths
    if (t.valueCents === null) tripsMissingRate += 1
    else mileageValue += t.valueCents
  }
  const mileageCents = vehicleMethod === 'mileage' ? mileageValue : 0
  return {
    categories: categoryOrder(expenses).map((category) => ({
      category,
      totalCents: totals.get(category)?.totalCents ?? 0,
      excluded: totals.get(category)?.excluded ?? false
    })),
    expensesCents,
    fuelExcludedCents,
    mileageTenths,
    mileageCents,
    tripsMissingRate,
    totalCents: expensesCents + mileageCents
  }
}

export type CsvCell = string | number | null | undefined

/**
 * Serialize rows to CSV (CRLF). Text cells that a spreadsheet would treat as a
 * formula (leading = + - @ tab CR) are prefixed with `'` — statement descriptions
 * are untrusted input. Numbers pass through untouched.
 */
export function toCsv(rows: CsvCell[][]): string {
  const cell = (v: CsvCell): string => {
    if (v === null || v === undefined) return ''
    if (typeof v === 'number') return String(v)
    let s = v
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  return `${rows.map((r) => r.map(cell).join(',')).join('\r\n')}\r\n`
}
