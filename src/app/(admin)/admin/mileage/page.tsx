import { ActionForm, ConfirmButton, SubmitButton } from '@/app/(admin)/admin/_components/ui'
import {
  rowClass,
  tableClass,
  td,
  tdNum,
  th,
  thNum
} from '@/app/(admin)/admin/_components/ui-classes'
import { getConCostSettings, listCons } from '@/lib/db/queries/cons'
import { listMileageRates, listTripYears, listTrips } from '@/lib/db/queries/mileage'
import { formatTenths } from '@/lib/expenses/mileage'
import { formatMoney } from '@/lib/expenses/money'
import { currentYear } from '@/lib/expenses/report-data'
import type { Route } from 'next'
import Link from 'next/link'
import { TripForm } from './_components/TripForm'
import {
  deleteRateAction,
  deleteTripAction,
  saveRateAction,
  saveVehicleMethodAction
} from './actions'

export const dynamic = 'force-dynamic'

export const metadata = { title: 'Mileage — Animeniacs admin' }

export default async function MileagePage({
  searchParams
}: {
  searchParams: { year?: string | string[] }
}) {
  const requested = Number(
    Array.isArray(searchParams.year) ? searchParams.year[0] : searchParams.year
  )
  const [tripYears, rates, cons, settings] = await Promise.all([
    listTripYears(),
    listMileageRates(),
    listCons(),
    getConCostSettings()
  ])
  const years = [...new Set([currentYear(), ...tripYears])].sort((a, b) => b - a)
  const year = years.includes(requested) ? requested : (years[0] ?? currentYear())
  const trips = await listTrips(year)
  const rateByYear = Object.fromEntries(rates.map((r) => [r.year, r.centsPerMile]))
  const totalTenths = trips.reduce((s, t) => s + t.tenths, 0)
  const totalValue = trips.reduce((s, t) => s + (t.valueCents ?? 0), 0)
  const lastVehicle = [...trips].reverse().find((t) => t.vehicle)?.vehicle ?? ''

  return (
    <div className="space-y-10">
      <div>
        <p className="eyebrow">Admin</p>
        <h1 className="mt-2 font-display text-3xl tracking-wide text-bone sm:text-4xl">Mileage</h1>
        <p className="mt-2 max-w-3xl text-sm text-muted">
          Business driving at the IRS standard rate. A trip’s value counts toward its con’s cost
          while the vehicle method is “IRS mileage rate”.
        </p>
      </div>

      <section className="panel p-5">
        <h2 className="mb-4 text-center font-display text-xl tracking-wide text-bone">
          Log a trip
        </h2>
        <TripForm
          cons={cons.map((c) => ({
            id: c.id,
            name: c.name,
            startDate: c.startDate,
            endDate: c.endDate
          }))}
          rates={rateByYear}
          lastVehicle={lastVehicle}
        />
      </section>

      <section>
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h2 className="font-display text-xl tracking-wide text-bone">Trips in {year}</h2>
          <div className="flex flex-wrap gap-2 text-sm">
            {years.map((y) => (
              <Link
                key={y}
                href={`/admin/mileage?year=${y}` as Route}
                className={y === year ? 'btn-neon' : 'btn-ghost'}
              >
                {y}
              </Link>
            ))}
            <a
              href={`/admin/expenses/reports/export?kind=mileage&year=${year}`}
              className="link-neon self-center"
            >
              Export IRS log (CSV)
            </a>
          </div>
        </div>
        {!rateByYear[year] && trips.length > 0 && (
          <p className="alert alert-warn mt-3">
            No IRS rate for {year} — these trips have no value yet.
          </p>
        )}
        <div className="mt-3 overflow-x-auto">
          <table className={tableClass}>
            <thead>
              <tr>
                <th className={th}>Date</th>
                <th className={th}>Route</th>
                <th className={th}>Purpose</th>
                <th className={th}>Con</th>
                <th className={thNum}>Miles</th>
                <th className={thNum}>Value</th>
                <th className={th} />
              </tr>
            </thead>
            <tbody>
              {trips.length === 0 && (
                <tr className={rowClass}>
                  <td className={`${td} text-muted`} colSpan={7}>
                    No trips logged in {year}.
                  </td>
                </tr>
              )}
              {trips.map((t) => (
                <tr key={t.id} className={rowClass}>
                  <td className={`${td} whitespace-nowrap font-mono`}>{t.tripOn}</td>
                  <td className={td}>
                    {t.fromPlace} → {t.toPlace}
                    {t.roundTrip && <span className="ml-1 text-xs text-faint">(round trip)</span>}
                  </td>
                  <td className={td}>{t.purpose}</td>
                  <td className={td}>
                    {t.conId ? (
                      <Link href={`/admin/cons/${t.conId}` as Route} className="link-neon">
                        {t.conName}
                      </Link>
                    ) : (
                      <span className="text-faint">—</span>
                    )}
                  </td>
                  <td className={tdNum}>{formatTenths(t.tenths)}</td>
                  <td className={tdNum}>
                    {t.valueCents === null ? (
                      <span className="text-faint">no rate</span>
                    ) : (
                      formatMoney(t.valueCents)
                    )}
                  </td>
                  <td className={td}>
                    <form action={deleteTripAction.bind(null, t.id)}>
                      <ConfirmButton message="Delete this trip?">Delete</ConfirmButton>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
            {trips.length > 0 && (
              <tfoot>
                <tr className="border-t border-line-strong">
                  <td className={`${td} text-bone`} colSpan={4}>
                    {trips.length} trip{trips.length === 1 ? '' : 's'}
                  </td>
                  <td className={`${tdNum} text-bone`}>{formatTenths(totalTenths)}</td>
                  <td className={`${tdNum} text-bone`}>{formatMoney(totalValue)}</td>
                  <td />
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </section>

      <div className="grid gap-8 lg:grid-cols-2">
        <section>
          <h2 className="font-display text-xl tracking-wide text-bone">IRS rate by year</h2>
          <p className="mt-1 text-sm text-muted">
            Cents per mile, entered each January from the IRS announcement. Never assumed.
          </p>
          <table className={`${tableClass} mt-3 max-w-sm`}>
            <tbody>
              {rates.length === 0 && (
                <tr className={rowClass}>
                  <td className={`${td} text-muted`}>No rates yet.</td>
                </tr>
              )}
              {rates.map((r) => (
                <tr key={r.year} className={rowClass}>
                  <td className={`${td} font-mono`}>{r.year}</td>
                  <td className={tdNum}>{r.centsPerMile}¢</td>
                  <td className={td}>
                    <form action={deleteRateAction.bind(null, r.year)}>
                      <ConfirmButton message={`Delete the ${r.year} rate?`}>Delete</ConfirmButton>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <ActionForm
            action={saveRateAction}
            resetOnOk
            className="panel mt-3 flex flex-wrap items-end gap-3 p-4 text-sm"
          >
            <label>
              <span className="field-label mb-1">Year</span>
              <input
                name="year"
                type="number"
                min={2000}
                max={2100}
                required
                defaultValue={currentYear()}
                className="field-input !w-24"
              />
            </label>
            <label>
              <span className="field-label mb-1">Cents per mile</span>
              <input
                name="centsPerMile"
                inputMode="decimal"
                required
                placeholder="e.g. 70"
                className="field-input !w-28"
              />
            </label>
            <SubmitButton>Save rate</SubmitButton>
          </ActionForm>
        </section>

        <section>
          <h2 className="font-display text-xl tracking-wide text-bone">Vehicle method</h2>
          <p className="mt-1 text-sm text-muted">
            IRS mileage rate (default): mileage value counts; gas charges are recorded but left out
            of con costs and tax totals. Actual gas: gas counts and mileage value does not. Confirm
            with your accountant.
          </p>
          <ActionForm action={saveVehicleMethodAction} className="panel mt-3 space-y-3 p-4 text-sm">
            <label className="flex items-center gap-2">
              <input
                type="radio"
                name="method"
                value="mileage"
                defaultChecked={settings.vehicleMethod === 'mileage'}
              />
              IRS mileage rate
            </label>
            <label className="flex items-center gap-2">
              <input
                type="radio"
                name="method"
                value="actual"
                defaultChecked={settings.vehicleMethod === 'actual'}
              />
              Actual gas
            </label>
            <SubmitButton className="btn-ghost">Save method</SubmitButton>
          </ActionForm>
        </section>
      </div>
    </div>
  )
}
