import { requireAdmin } from '@/lib/auth/require-admin'
import { formatTenths } from '@/lib/expenses/mileage'
import { centsToDecimal } from '@/lib/expenses/money'
import { loadYearReport } from '@/lib/expenses/report-data'
import { type CsvCell, taxSummary, toCsv } from '@/lib/expenses/reports'

// Route handlers are NOT covered by the (admin) layout gate — check here.
export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

/**
 * CSV exports for a year: `expenses` (every expense), `tax` (year-end summary)
 * and `mileage` (IRS-style log: date, destination, purpose, miles). Text cells
 * are formula-injection guarded by `toCsv`.
 */
export async function GET(req: Request) {
  if (!(await requireAdmin())) return new Response('Not authorized.', { status: 403 })
  const url = new URL(req.url)
  const kind = url.searchParams.get('kind')
  const { year, expenses, trips, vehicleMethod } = await loadYearReport(
    url.searchParams.get('year') ?? undefined
  )

  let rows: CsvCell[][]
  if (kind === 'expenses') {
    rows = [
      ['Date', 'Vendor', 'Category', 'Con', 'Account', 'Amount', 'Note'],
      ...expenses.map((e) => [
        e.spentOn,
        e.vendor,
        e.categoryName,
        e.conName,
        e.accountName ?? 'Cash / manual',
        centsToDecimal(e.amountCents),
        e.note
      ])
    ]
  } else if (kind === 'mileage') {
    rows = [
      [
        'Date',
        'From',
        'Destination',
        'Business purpose',
        'Miles',
        'Round trip',
        'Odometer start',
        'Odometer end',
        'Vehicle',
        'Con',
        'Value'
      ],
      ...trips.map((t) => [
        t.tripOn,
        t.fromPlace,
        t.toPlace,
        t.purpose,
        formatTenths(t.tenths),
        t.roundTrip ? 'yes' : 'no',
        t.odometerStart,
        t.odometerEnd,
        t.vehicle,
        t.conName,
        t.valueCents === null ? 'no rate' : centsToDecimal(t.valueCents)
      ]),
      [],
      ['Total miles', formatTenths(trips.reduce((s, t) => s + t.tenths, 0))]
    ]
  } else if (kind === 'tax') {
    const t = taxSummary(expenses, trips, vehicleMethod)
    rows = [
      [
        `Tax summary ${year}`,
        `Vehicle method: ${vehicleMethod === 'mileage' ? 'IRS mileage rate' : 'actual gas'}`
      ],
      ['Category', 'Total', 'Counted'],
      ...t.categories.map((c) => [
        c.category,
        centsToDecimal(c.totalCents),
        c.excluded ? 'no (mileage rate in use)' : 'yes'
      ]),
      [
        `Mileage (${formatTenths(t.mileageTenths)} mi)`,
        centsToDecimal(t.mileageCents),
        vehicleMethod === 'mileage' ? 'yes' : 'no (actual gas in use)'
      ],
      ['Total', centsToDecimal(t.totalCents), ''],
      ...(t.tripsMissingRate > 0
        ? [[`${t.tripsMissingRate} trip(s) have no IRS rate for ${year}`]]
        : [])
    ]
  } else {
    return new Response('Unknown export.', { status: 400 })
  }

  return new Response(toCsv(rows), {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="animeniacs-${kind}-${year}.csv"`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff'
    }
  })
}
