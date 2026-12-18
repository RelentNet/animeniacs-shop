import { ConfirmButton } from '@/app/(admin)/admin/_components/ui'
import {
  rowClass,
  tableClass,
  td,
  tdNum,
  th,
  thNum
} from '@/app/(admin)/admin/_components/ui-classes'
import { getConSheet } from '@/lib/db/queries/cons'
import { formatTenths } from '@/lib/expenses/mileage'
import { centsToDecimal, formatMoney } from '@/lib/expenses/money'
import { mobileLocationId, mobileSalesForDates } from '@/lib/square/mobile-sales'
import type { Route } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ConForm } from '../_components/ConForm'
import { basisLabel } from '../_components/cost-basis'
import { deleteConAction, updateConAction } from '../actions'

export const dynamic = 'force-dynamic'

export const metadata = { title: 'Con sheet — Animeniacs admin' }

/** Best-effort Mobile sales for the con's dates; the sheet still renders if Square is down. */
async function salesFor(startDate: string, endDate: string) {
  if (!mobileLocationId()) return { status: 'unconfigured' as const }
  try {
    return { status: 'ok' as const, ...(await mobileSalesForDates(startDate, endDate)) }
  } catch {
    return { status: 'error' as const }
  }
}

export default async function ConSheetPage({ params }: { params: { id: string } }) {
  const sheet = await getConSheet(params.id)
  if (!sheet) notFound()
  const { con, cost, expenses, trips, settings } = sheet
  const sales = await salesFor(con.startDate, con.endDate)
  const mileageOn = settings.vehicleMethod === 'mileage'

  return (
    <div className="space-y-10">
      <div>
        <p className="eyebrow">
          <Link href={'/admin/cons' as Route} className="link-neon">
            Cons
          </Link>
        </p>
        <h1 className="mt-2 font-display text-3xl tracking-wide text-bone sm:text-4xl">
          {con.name}
        </h1>
        <p className="mt-1 font-mono text-sm text-muted">
          {con.startDate}
          {con.endDate !== con.startDate ? ` → ${con.endDate}` : ''}
          {con.city ? ` · ${con.city}` : ''}
        </p>
      </div>

      <section className="grid gap-4 sm:grid-cols-3">
        <div className="panel p-4">
          <p className="field-label">Mobile sales (pre-tax)</p>
          <p className="mt-1 font-mono text-2xl text-bone">
            {sales.status === 'ok' ? formatMoney(sales.salesCents) : '—'}
          </p>
          <p className="text-xs text-faint">
            {sales.status === 'ok'
              ? `${sales.orderCount} orders`
              : sales.status === 'error'
                ? 'Square didn’t answer — try again later'
                : 'Mobile location not configured'}
          </p>
        </div>
        <div className="panel p-4">
          <p className="field-label">Actual costs</p>
          <p className="mt-1 font-mono text-2xl text-bone">{formatMoney(cost.actualCents)}</p>
          <p className="text-xs text-faint">
            {formatMoney(cost.expensesCents)} expenses + {formatMoney(cost.mileageCents)} mileage
          </p>
        </div>
        <div className="panel p-4">
          <p className="field-label">Con cost</p>
          <p className="mt-1 font-mono text-2xl text-neon-soft">{formatMoney(cost.costCents)}</p>
          <p className="text-xs text-faint">
            {basisLabel(cost.basis)}
            {cost.basis === 'floor' ? ` — minimum ${formatMoney(settings.defaultCents)}` : ''}
          </p>
        </div>
      </section>
      <p className="-mt-6 text-xs text-faint">
        Profit and artist pay come later, once cost per piece and card fees are in (P2/P3).
      </p>

      <section>
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h2 className="font-display text-xl tracking-wide text-bone">Expenses</h2>
          <Link href={`/admin/expenses?conId=${con.id}` as Route} className="link-neon text-sm">
            Add / filter expenses for this con
          </Link>
        </div>
        <div className="mt-3 overflow-x-auto">
          <table className={tableClass}>
            <thead>
              <tr>
                <th className={th}>Date</th>
                <th className={th}>Vendor</th>
                <th className={th}>Category</th>
                <th className={th}>Account</th>
                <th className={thNum}>Amount</th>
                <th className={th}>Counts?</th>
                <th className={th}>Receipt</th>
              </tr>
            </thead>
            <tbody>
              {expenses.length === 0 && (
                <tr className={rowClass}>
                  <td className={`${td} text-muted`} colSpan={7}>
                    No expenses tagged to this con.
                  </td>
                </tr>
              )}
              {expenses.map((e) => {
                const counts = e.countsConCost && !(e.isFuel && mileageOn)
                return (
                  <tr key={e.id} className={rowClass}>
                    <td className={`${td} whitespace-nowrap font-mono`}>{e.spentOn}</td>
                    <td className={td}>
                      <Link href={`/admin/expenses/${e.id}` as Route} className="link-neon">
                        {e.vendor}
                      </Link>
                    </td>
                    <td className={td}>{e.categoryName}</td>
                    <td className={td}>
                      {e.accountName ?? <span className="text-faint">Cash</span>}
                    </td>
                    <td className={`${tdNum} ${counts ? '' : 'text-faint'}`}>
                      {formatMoney(e.amountCents)}
                    </td>
                    <td className={`${td} text-xs`}>
                      {counts ? (
                        <span className="text-neon-soft">con cost</span>
                      ) : e.isFuel && mileageOn ? (
                        <span className="text-faint">no — mileage rate in use</span>
                      ) : (
                        <span className="text-faint">no — not a con-cost category</span>
                      )}
                    </td>
                    <td className={td}>
                      {e.receiptIds.map((rid, i) => (
                        <a
                          key={rid}
                          href={`/admin/expenses/receipts/${rid}`}
                          target="_blank"
                          rel="noreferrer"
                          className="link-neon mr-2"
                        >
                          {i === 0 ? 'View' : `#${i + 1}`}
                        </a>
                      ))}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        {cost.fuelExcludedCents > 0 && (
          <p className="mt-2 text-xs text-faint">
            {formatMoney(cost.fuelExcludedCents)} of fuel is left out while the IRS mileage rate is
            in use.
          </p>
        )}
      </section>

      <section>
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h2 className="font-display text-xl tracking-wide text-bone">Mileage</h2>
          <Link href={'/admin/mileage' as Route} className="link-neon text-sm">
            Log a trip
          </Link>
        </div>
        {!mileageOn && trips.length > 0 && (
          <p className="mt-2 text-xs text-faint">
            Vehicle method is actual gas, so mileage value is not counted.
          </p>
        )}
        <div className="mt-3 overflow-x-auto">
          <table className={tableClass}>
            <thead>
              <tr>
                <th className={th}>Date</th>
                <th className={th}>Route</th>
                <th className={th}>Purpose</th>
                <th className={thNum}>Miles</th>
                <th className={thNum}>Value</th>
              </tr>
            </thead>
            <tbody>
              {trips.length === 0 && (
                <tr className={rowClass}>
                  <td className={`${td} text-muted`} colSpan={5}>
                    No trips tagged to this con.
                  </td>
                </tr>
              )}
              {trips.map((t) => (
                <tr key={t.id} className={rowClass}>
                  <td className={`${td} whitespace-nowrap font-mono`}>{t.tripOn}</td>
                  <td className={td}>
                    {t.fromPlace} → {t.toPlace}
                  </td>
                  <td className={td}>{t.purpose}</td>
                  <td className={tdNum}>{formatTenths(t.tenths)}</td>
                  <td className={tdNum}>
                    {t.valueCents === null ? (
                      <span className="text-faint">no rate</span>
                    ) : (
                      formatMoney(t.valueCents)
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="panel p-5">
        <h2 className="mb-4 font-display text-xl tracking-wide text-bone">Edit con</h2>
        <ConForm
          action={updateConAction.bind(null, con.id)}
          submitLabel="Save con"
          initial={{
            name: con.name,
            startDate: con.startDate,
            endDate: con.endDate,
            city: con.city ?? '',
            costOverride:
              con.costOverrideCents === null ? '' : centsToDecimal(con.costOverrideCents),
            costsFinal: con.costsFinal,
            notes: con.notes ?? ''
          }}
        />
      </section>

      <form action={deleteConAction.bind(null, con.id)}>
        <ConfirmButton message="Delete this con? Its expenses and trips stay, untagged.">
          Delete con
        </ConfirmButton>
      </form>
    </div>
  )
}
