import 'server-only'
import { getConCostSettings } from '@/lib/db/queries/cons'
import {
  type ReportExpenseRow,
  getReportExpenses,
  listExpenseYears
} from '@/lib/db/queries/expenses'
import { type TripRow, listTripYears, listTrips } from '@/lib/db/queries/mileage'
import type { VehicleMethod } from './con-cost'

/** Everything the reports page and the CSV exports need for one year. */
export interface YearReportData {
  year: number
  years: number[]
  expenses: ReportExpenseRow[]
  trips: TripRow[]
  vehicleMethod: VehicleMethod
}

export function currentYear(): number {
  return Number(
    new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', year: 'numeric' }).format(
      new Date()
    )
  )
}

export async function loadYearReport(requested: string | undefined): Promise<YearReportData> {
  const [expenseYears, tripYears, settings] = await Promise.all([
    listExpenseYears(),
    listTripYears(),
    getConCostSettings()
  ])
  const years = [...new Set([currentYear(), ...expenseYears, ...tripYears])].sort((a, b) => b - a)
  const n = Number(requested)
  const year = Number.isInteger(n) && years.includes(n) ? n : (years[0] ?? currentYear())
  const [expenses, trips] = await Promise.all([getReportExpenses(year), listTrips(year)])
  return { year, years, expenses, trips, vehicleMethod: settings.vehicleMethod }
}
