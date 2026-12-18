import { ActionForm, SubmitButton } from '@/app/(admin)/admin/_components/ui'
import {
  rowClass,
  tableClass,
  td,
  tdNum,
  th,
  thNum
} from '@/app/(admin)/admin/_components/ui-classes'
import { listCons } from '@/lib/db/queries/cons'
import {
  ExpenseFilterSchema,
  countUnreviewed,
  listAccounts,
  listCategories,
  listExpenses,
  listUnreviewed
} from '@/lib/db/queries/expenses'
import { formatMoney } from '@/lib/expenses/money'
import type { Route } from 'next'
import Link from 'next/link'
import { ExpenseForm } from './_components/ExpenseForm'
import { decideTransactionAction, saveCategoryAction } from './actions'

// Reads the DB per request; admin-only (gated by the (admin) layout).
export const dynamic = 'force-dynamic'

export const metadata = { title: 'Expenses — Animeniacs admin' }

type SP = Record<string, string | string[] | undefined>
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) || undefined

export default async function ExpensesPage({ searchParams }: { searchParams: SP }) {
  const parsed = ExpenseFilterSchema.safeParse({
    month: one(searchParams.month),
    categoryId: one(searchParams.categoryId),
    conId: one(searchParams.conId),
    accountId: one(searchParams.accountId),
    q: one(searchParams.q)
  })
  const filter = parsed.success ? parsed.data : {}

  const [categories, allCategories, cons, accounts, rows, unreviewedCount, unreviewed] =
    await Promise.all([
      listCategories(),
      listCategories(true),
      listCons(),
      listAccounts(),
      listExpenses(filter),
      countUnreviewed(),
      listUnreviewed(50)
    ])
  const total = rows.reduce((s, r) => s + r.amountCents, 0)
  const conOptions = cons.map((c) => ({
    id: c.id,
    name: c.name,
    startDate: c.startDate,
    endDate: c.endDate
  }))
  const catOptions = categories.map((c) => ({ id: c.id, name: c.name }))
  const preselectCon = typeof filter.conId === 'string' && filter.conId !== 'none'

  return (
    <div className="space-y-10">
      <div>
        <p className="eyebrow">Admin</p>
        <h1 className="mt-2 font-display text-3xl tracking-wide text-bone sm:text-4xl">Expenses</h1>
        <p className="mt-2 max-w-3xl text-sm text-muted">
          Business spending from statements and manual entries. Expenses tagged to a con in a
          con-cost category set that con’s cost. Receipts are private and only open for admins.
        </p>
        <div className="mt-4 flex flex-wrap gap-3 text-sm">
          <Link href={'/admin/expenses/import' as Route} className="btn-ghost">
            Import a statement
          </Link>
          <Link href={'/admin/expenses/rules' as Route} className="btn-ghost">
            Vendor rules
          </Link>
          <Link href={'/admin/expenses/reports' as Route} className="btn-ghost">
            Reports &amp; tax summary
          </Link>
        </div>
        {unreviewedCount > 0 && (
          <p className="alert alert-warn mt-4">
            {unreviewedCount === 1
              ? '1 imported statement row still needs a decision'
              : `${unreviewedCount} imported statement rows still need a decision`}{' '}
            — see “Waiting for a decision” below.
          </p>
        )}
      </div>

      <section className="panel p-5">
        <h2 className="font-display text-xl tracking-wide text-bone">Add an expense</h2>
        <p className="mb-4 mt-1 text-sm text-muted">
          For cash, Venmo and anything not on a statement.
        </p>
        <ExpenseForm
          categories={catOptions}
          cons={conOptions}
          accounts={accounts.map((a) => ({ id: a.id, name: a.name }))}
          initial={preselectCon ? { conId: filter.conId } : undefined}
        />
      </section>

      <section>
        <h2 className="font-display text-xl tracking-wide text-bone">All expenses</h2>
        <form method="get" className="mt-3 flex flex-wrap items-end gap-3 text-sm">
          <label>
            <span className="field-label mb-1">Month</span>
            <input type="month" name="month" defaultValue={filter.month} className="field-input" />
          </label>
          <label>
            <span className="field-label mb-1">Category</span>
            <select
              name="categoryId"
              defaultValue={filter.categoryId ?? ''}
              className="field-select"
            >
              <option value="">All</option>
              {allCategories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className="field-label mb-1">Con</span>
            <select name="conId" defaultValue={filter.conId ?? ''} className="field-select">
              <option value="">All</option>
              <option value="none">No con</option>
              {cons.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className="field-label mb-1">Account</span>
            <select name="accountId" defaultValue={filter.accountId ?? ''} className="field-select">
              <option value="">All</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className="field-label mb-1">Search</span>
            <input
              name="q"
              defaultValue={filter.q}
              placeholder="Vendor or note"
              className="field-input"
            />
          </label>
          <button type="submit" className="btn-ghost">
            Filter
          </button>
          <Link href={'/admin/expenses' as Route} className="link-neon pb-2">
            Clear
          </Link>
        </form>
        {!parsed.success && <p className="alert alert-error mt-3">Ignored an invalid filter.</p>}

        <div className="mt-4 overflow-x-auto">
          <table className={tableClass}>
            <thead>
              <tr>
                <th className={th}>Date</th>
                <th className={th}>Vendor</th>
                <th className={th}>Category</th>
                <th className={th}>Con</th>
                <th className={th}>Account</th>
                <th className={thNum}>Amount</th>
                <th className={th}>Receipt</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 && (
                <tr className={rowClass}>
                  <td className={`${td} text-muted`} colSpan={7}>
                    No expenses match.
                  </td>
                </tr>
              )}
              {rows.map((r) => (
                <tr key={r.id} className={rowClass}>
                  <td className={`${td} whitespace-nowrap font-mono`}>{r.spentOn}</td>
                  <td className={td}>
                    <Link href={`/admin/expenses/${r.id}` as Route} className="link-neon">
                      {r.vendor}
                    </Link>
                    {r.note && <div className="text-xs text-faint">{r.note}</div>}
                  </td>
                  <td className={td}>{r.categoryName}</td>
                  <td className={td}>
                    {r.conId ? (
                      <Link href={`/admin/cons/${r.conId}` as Route} className="link-neon">
                        {r.conName}
                      </Link>
                    ) : (
                      <span className="text-faint">—</span>
                    )}
                  </td>
                  <td className={td}>
                    {r.accountName ?? <span className="text-faint">Cash</span>}
                  </td>
                  <td className={tdNum}>{formatMoney(r.amountCents)}</td>
                  <td className={td}>
                    {r.receiptIds.map((id, i) => (
                      <a
                        key={id}
                        href={`/admin/expenses/receipts/${id}`}
                        target="_blank"
                        rel="noreferrer"
                        className="link-neon mr-2"
                      >
                        {i === 0 ? 'View' : `#${i + 1}`}
                      </a>
                    ))}
                  </td>
                </tr>
              ))}
            </tbody>
            {rows.length > 0 && (
              <tfoot>
                <tr className="border-t border-line-strong">
                  <td className={`${td} text-muted`} colSpan={5}>
                    {rows.length} expense{rows.length === 1 ? '' : 's'}
                    {rows.length >= 500 ? ' (first 500 — narrow the filter)' : ''}
                  </td>
                  <td className={`${tdNum} text-bone`}>{formatMoney(total)}</td>
                  <td />
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </section>

      {unreviewed.length > 0 && (
        <section>
          <h2 className="font-display text-xl tracking-wide text-bone">Waiting for a decision</h2>
          <p className="mt-1 text-sm text-muted">
            Statement rows saved with “Later”. Save each as an expense or ignore it.
          </p>
          <div className="mt-3 space-y-2">
            {unreviewed.map((u) => (
              <ActionForm
                key={u.id}
                action={decideTransactionAction}
                compact
                className="panel flex flex-wrap items-center gap-2 p-3 text-sm"
              >
                <input type="hidden" name="transactionId" value={u.id} />
                <span className="w-24 font-mono">{u.postedOn}</span>
                <span className="min-w-48 flex-1 text-bone">{u.description}</span>
                <span className="text-faint">{u.accountName}</span>
                <span className="w-24 text-right font-mono">{formatMoney(u.amountCents)}</span>
                <select name="categoryId" defaultValue="" className="field-select !w-auto">
                  <option value="">Category…</option>
                  {catOptions.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
                <select name="conId" defaultValue="" className="field-select !w-auto">
                  <option value="">No con</option>
                  {cons.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
                <button type="submit" name="decision" value="expense" className="btn-neon">
                  Expense
                </button>
                <button type="submit" name="decision" value="ignore" className="btn-ghost">
                  Ignore
                </button>
              </ActionForm>
            ))}
          </div>
        </section>
      )}

      <section>
        <h2 className="font-display text-xl tracking-wide text-bone">Categories</h2>
        <p className="mt-1 max-w-3xl text-sm text-muted">
          <strong className="text-bone">Con cost</strong>: counts toward a con’s cost when tagged to
          it. <strong className="text-bone">Materials</strong>: materials/ink/printer spending —
          never con cost (it reaches profit through cost per piece).{' '}
          <strong className="text-bone">Fuel</strong>: left out of con cost and tax totals while the
          mileage rate is in use.
        </p>
        <div className="mt-3 space-y-2">
          {[...allCategories, null].map((c) => (
            <ActionForm
              key={c?.id ?? 'new'}
              action={saveCategoryAction}
              compact
              resetOnOk={!c}
              className="panel flex flex-wrap items-center gap-3 p-3 text-sm"
            >
              <input type="hidden" name="id" value={c?.id ?? ''} />
              <input
                name="name"
                required
                defaultValue={c?.name}
                placeholder="New category"
                className="field-input !w-72"
              />
              <label className="flex items-center gap-1">
                <input type="checkbox" name="countsConCost" defaultChecked={c?.countsConCost} />
                Con cost
              </label>
              <label className="flex items-center gap-1">
                <input type="checkbox" name="isMaterials" defaultChecked={c?.isMaterials} />
                Materials
              </label>
              <label className="flex items-center gap-1">
                <input type="checkbox" name="isFuel" defaultChecked={c?.isFuel} />
                Fuel
              </label>
              <label className="flex items-center gap-1">
                <input type="checkbox" name="active" defaultChecked={c ? c.active : true} />
                Active
              </label>
              <label className="flex items-center gap-1">
                Sort
                <input
                  name="sort"
                  type="number"
                  min={0}
                  defaultValue={c?.sort ?? 200}
                  className="field-input !w-20"
                />
              </label>
              <SubmitButton className="btn-ghost">{c ? 'Save' : 'Add'}</SubmitButton>
            </ActionForm>
          ))}
        </div>
      </section>
    </div>
  )
}
