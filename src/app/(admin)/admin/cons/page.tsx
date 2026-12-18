import { ActionForm, SubmitButton } from '@/app/(admin)/admin/_components/ui'
import {
  rowClass,
  tableClass,
  td,
  tdNum,
  th,
  thNum
} from '@/app/(admin)/admin/_components/ui-classes'
import { getConCostSettings, listConsWithCost } from '@/lib/db/queries/cons'
import { centsToDecimal, formatMoney } from '@/lib/expenses/money'
import { mobileLocationId } from '@/lib/square/mobile-sales'
import type { Route } from 'next'
import Link from 'next/link'
import { ConForm } from './_components/ConForm'
import { FindCons } from './_components/FindCons'
import { basisLabel } from './_components/cost-basis'
import { createConAction, saveDefaultCostAction } from './actions'

export const dynamic = 'force-dynamic'

export const metadata = { title: 'Cons — Animeniacs admin' }

export default async function ConsPage() {
  const [rows, settings] = await Promise.all([listConsWithCost(), getConCostSettings()])

  return (
    <div className="space-y-10">
      <div>
        <p className="eyebrow">Admin</p>
        <h1 className="mt-2 font-display text-3xl tracking-wide text-bone sm:text-4xl">Cons</h1>
        <p className="mt-2 max-w-3xl text-sm text-muted">
          Con cost = its con-cost expenses + mileage, but at least the minimum (
          {formatMoney(settings.defaultCents)}) until you tick <em>Costs final</em>. An override
          replaces it. Mobile sales belong to a con by America/Chicago date, so con dates can’t
          overlap.
        </p>
      </div>

      <section>
        <div className="overflow-x-auto">
          <table className={tableClass}>
            <thead>
              <tr>
                <th className={th}>Con</th>
                <th className={th}>Dates</th>
                <th className={th}>City</th>
                <th className={thNum}>Expenses</th>
                <th className={thNum}>Mileage</th>
                <th className={thNum}>Actual</th>
                <th className={thNum}>Con cost</th>
                <th className={th}>Basis</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 && (
                <tr className={rowClass}>
                  <td className={`${td} text-muted`} colSpan={8}>
                    No cons yet — add one below or find them from sales.
                  </td>
                </tr>
              )}
              {rows.map(({ con, cost, expenseCount, tripCount, tripsMissingRate }) => (
                <tr key={con.id} className={rowClass}>
                  <td className={td}>
                    <Link href={`/admin/cons/${con.id}` as Route} className="link-neon">
                      {con.name}
                    </Link>
                  </td>
                  <td className={`${td} whitespace-nowrap font-mono`}>
                    {con.startDate}
                    {con.endDate !== con.startDate ? ` → ${con.endDate}` : ''}
                  </td>
                  <td className={td}>{con.city ?? <span className="text-faint">—</span>}</td>
                  <td className={tdNum}>
                    {formatMoney(cost.expensesCents)}
                    <span className="ml-1 text-xs text-faint">({expenseCount})</span>
                  </td>
                  <td className={tdNum}>
                    {formatMoney(cost.mileageCents)}
                    <span className="ml-1 text-xs text-faint">
                      ({tripCount}
                      {tripsMissingRate > 0 ? `, ${tripsMissingRate} no rate` : ''})
                    </span>
                  </td>
                  <td className={tdNum}>{formatMoney(cost.actualCents)}</td>
                  <td className={`${tdNum} text-bone`}>{formatMoney(cost.costCents)}</td>
                  <td className={`${td} text-xs text-muted`}>{basisLabel(cost.basis)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="panel p-5">
        <h2 className="mb-4 font-display text-xl tracking-wide text-bone">Add a con</h2>
        <ConForm action={createConAction} submitLabel="Add con" resetOnOk />
      </section>

      <section className="panel p-5">
        <h2 className="font-display text-xl tracking-wide text-bone">Find cons from sales</h2>
        <p className="mb-4 mt-1 text-sm text-muted">
          Groups past Mobile-location sale days into proposed cons (a gap of more than 2 days starts
          a new one; groups under 10 orders are skipped). Name and confirm each to backfill.
        </p>
        <FindCons mobileConfigured={!!mobileLocationId()} />
      </section>

      <section>
        <h2 className="font-display text-xl tracking-wide text-bone">Minimum con cost</h2>
        <ActionForm
          action={saveDefaultCostAction}
          className="panel mt-3 flex flex-wrap items-end gap-3 p-4 text-sm"
        >
          <label>
            <span className="field-label mb-1">Every con costs at least ($)</span>
            <input
              name="defaultCost"
              inputMode="decimal"
              required
              defaultValue={centsToDecimal(settings.defaultCents)}
              className="field-input !w-36"
            />
          </label>
          <SubmitButton className="btn-ghost">Save</SubmitButton>
        </ActionForm>
      </section>
    </div>
  )
}
