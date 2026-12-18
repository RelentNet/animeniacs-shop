import {
  rowClass,
  tableClass,
  td,
  tdNum,
  th,
  thNum
} from '@/app/(admin)/admin/_components/ui-classes'
import { countUnreviewed } from '@/lib/db/queries/expenses'
import { formatTenths } from '@/lib/expenses/mileage'
import { formatMoney } from '@/lib/expenses/money'
import { loadYearReport } from '@/lib/expenses/report-data'
import { byAccount, byCon, byMonthCategory, taxSummary } from '@/lib/expenses/reports'
import type { Route } from 'next'
import Link from 'next/link'

export const dynamic = 'force-dynamic'

export const metadata = { title: 'Expense reports — Animeniacs admin' }

function monthLabel(ym: string): string {
  return new Date(`${ym}-01T00:00:00Z`).toLocaleString('en-US', { month: 'short', timeZone: 'UTC' })
}

export default async function ReportsPage({
  searchParams
}: {
  searchParams: { year?: string | string[] }
}) {
  const requested = Array.isArray(searchParams.year) ? searchParams.year[0] : searchParams.year
  const [data, unreviewed] = await Promise.all([loadYearReport(requested), countUnreviewed()])
  const { year, years, expenses, trips, vehicleMethod } = data
  const grid = byMonthCategory(expenses)
  const cons = byCon(expenses)
  const accounts = byAccount(expenses)
  const tax = taxSummary(expenses, trips, vehicleMethod)
  const exportHref = (kind: string) => `/admin/expenses/reports/export?kind=${kind}&year=${year}`

  return (
    <div className="space-y-10">
      <div>
        <p className="eyebrow">
          <Link href={'/admin/expenses' as Route} className="link-neon">
            Expenses
          </Link>
        </p>
        <h1 className="mt-2 font-display text-3xl tracking-wide text-bone">Reports — {year}</h1>
        <div className="mt-3 flex flex-wrap gap-2 text-sm">
          {years.map((y) => (
            <Link
              key={y}
              href={`/admin/expenses/reports?year=${y}` as Route}
              className={y === year ? 'btn-neon' : 'btn-ghost'}
            >
              {y}
            </Link>
          ))}
        </div>
        {unreviewed > 0 && (
          <p className="alert alert-warn mt-4">
            {unreviewed} imported row{unreviewed === 1 ? '' : 's'} still waiting for a decision —
            these totals leave them out.{' '}
            <Link href={'/admin/expenses' as Route} className="underline">
              Review them
            </Link>
          </p>
        )}
      </div>

      <section className="panel p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h2 className="font-display text-xl tracking-wide text-bone">Year-end tax summary</h2>
          <div className="flex flex-wrap gap-3 text-sm">
            <a href={exportHref('tax')} className="link-neon">
              Summary CSV
            </a>
            <a href={exportHref('expenses')} className="link-neon">
              All expenses CSV
            </a>
            <a href={exportHref('mileage')} className="link-neon">
              Mileage log CSV (IRS)
            </a>
          </div>
        </div>
        <p className="mt-1 text-sm text-muted">
          Vehicle method:{' '}
          <strong className="text-bone">
            {vehicleMethod === 'mileage' ? 'IRS mileage rate' : 'actual gas'}
          </strong>
          {vehicleMethod === 'mileage'
            ? ' — Fuel is listed but left out of the total; mileage value counts.'
            : ' — Fuel counts; mileage value is left out.'}{' '}
          Confirm the method with your accountant.
        </p>
        <table className={`${tableClass} mt-4 max-w-xl`}>
          <tbody>
            {tax.categories.map((c) => (
              <tr key={c.category} className={rowClass}>
                <td className={td}>
                  {c.category}
                  {c.excluded && <span className="ml-2 text-xs text-faint">(excluded)</span>}
                </td>
                <td className={`${tdNum} ${c.excluded ? 'text-faint line-through' : ''}`}>
                  {formatMoney(c.totalCents)}
                </td>
              </tr>
            ))}
            <tr className={rowClass}>
              <td className={td}>
                Mileage: {formatTenths(tax.mileageTenths)} mi
                {vehicleMethod === 'actual' && (
                  <span className="ml-2 text-xs text-faint">(excluded)</span>
                )}
              </td>
              <td className={tdNum}>{formatMoney(tax.mileageCents)}</td>
            </tr>
            <tr className="border-t border-line-strong">
              <td className={`${td} text-bone`}>Total</td>
              <td className={`${tdNum} text-bone`}>{formatMoney(tax.totalCents)}</td>
            </tr>
          </tbody>
        </table>
        {tax.tripsMissingRate > 0 && (
          <p className="alert alert-warn mt-3">
            {tax.tripsMissingRate} trip(s) in {year} have no IRS rate yet, so their value is
            missing.{' '}
            <Link href={'/admin/mileage' as Route} className="underline">
              Add the {year} rate
            </Link>
          </p>
        )}
      </section>

      <section>
        <h2 className="font-display text-xl tracking-wide text-bone">By month × category</h2>
        {grid.rows.length === 0 ? (
          <p className="mt-2 text-sm text-muted">No expenses in {year}.</p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className={tableClass}>
              <thead>
                <tr>
                  <th className={th}>Category</th>
                  {grid.months.map((m) => (
                    <th key={m} className={thNum}>
                      {monthLabel(m)}
                    </th>
                  ))}
                  <th className={thNum}>Total</th>
                </tr>
              </thead>
              <tbody>
                {grid.rows.map((r) => (
                  <tr key={r.category} className={rowClass}>
                    <td className={`${td} whitespace-nowrap`}>{r.category}</td>
                    {grid.months.map((m) => (
                      <td key={m} className={tdNum}>
                        {r.byMonth[m] ? (
                          formatMoney(r.byMonth[m] ?? 0)
                        ) : (
                          <span className="text-faint">—</span>
                        )}
                      </td>
                    ))}
                    <td className={`${tdNum} text-bone`}>{formatMoney(r.totalCents)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t border-line-strong">
                  <td className={`${td} text-bone`}>Total</td>
                  {grid.months.map((m) => (
                    <td key={m} className={`${tdNum} text-bone`}>
                      {formatMoney(grid.monthTotals[m] ?? 0)}
                    </td>
                  ))}
                  <td className={`${tdNum} text-bone`}>{formatMoney(grid.totalCents)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </section>

      <div className="grid gap-8 lg:grid-cols-2">
        <section>
          <h2 className="font-display text-xl tracking-wide text-bone">By con</h2>
          <table className={`${tableClass} mt-3`}>
            <tbody>
              {cons.map((g) => (
                <tr key={g.key ?? 'none'} className={rowClass}>
                  <td className={td}>
                    {g.key ? (
                      <Link href={`/admin/cons/${g.key}` as Route} className="link-neon">
                        {g.label}
                      </Link>
                    ) : (
                      <span className="text-muted">{g.label}</span>
                    )}
                  </td>
                  <td className={`${tdNum} text-faint`}>{g.count}</td>
                  <td className={tdNum}>{formatMoney(g.totalCents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2 text-xs text-faint">
            All categories. A con’s cost uses only its con-cost categories plus mileage — see the
            con sheet.
          </p>
        </section>
        <section>
          <h2 className="font-display text-xl tracking-wide text-bone">By account</h2>
          <table className={`${tableClass} mt-3`}>
            <tbody>
              {accounts.map((g) => (
                <tr key={g.key ?? 'none'} className={rowClass}>
                  <td className={td}>{g.label}</td>
                  <td className={`${tdNum} text-faint`}>{g.count}</td>
                  <td className={tdNum}>{formatMoney(g.totalCents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>
    </div>
  )
}
