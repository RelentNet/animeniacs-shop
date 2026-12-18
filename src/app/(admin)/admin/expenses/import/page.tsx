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
import { listAccounts, listCategories, listRecentImports } from '@/lib/db/queries/expenses'
import type { Route } from 'next'
import Link from 'next/link'
import { createAccountAction, setAccountActiveAction } from '../actions'
import { ImportWizard } from './_components/ImportWizard'

export const dynamic = 'force-dynamic'

export const metadata = { title: 'Import a statement — Animeniacs admin' }

export default async function ImportPage() {
  const [accounts, categories, cons, imports] = await Promise.all([
    listAccounts(true),
    listCategories(),
    listCons(),
    listRecentImports()
  ])
  const active = accounts.filter((a) => a.active)

  return (
    <div className="space-y-10">
      <div>
        <p className="eyebrow">
          <Link href={'/admin/expenses' as Route} className="link-neon">
            Expenses
          </Link>
        </p>
        <h1 className="mt-2 font-display text-3xl tracking-wide text-bone">Import a statement</h1>
        <p className="mt-2 max-w-3xl text-sm text-muted">
          Download a CSV or OFX/QFX (“Quicken”) file from your bank or card, then upload it here.
          The file is read in memory and not kept. Money going out is suggested as an expense; money
          coming in (deposits, transfers) defaults to Ignore. Rows already imported are skipped.
        </p>
      </div>

      <section className="panel p-5">
        <h2 className="font-display text-xl tracking-wide text-bone">Upload</h2>
        <div className="mt-4">
          <ImportWizard
            accounts={active.map((a) => ({ id: a.id, name: a.name, hasMapping: !!a.csvMapping }))}
            categories={categories.map((c) => ({ id: c.id, name: c.name }))}
            cons={cons.map((c) => ({ id: c.id, name: `${c.name} (${c.startDate})` }))}
          />
        </div>
      </section>

      <section>
        <h2 className="font-display text-xl tracking-wide text-bone">Accounts</h2>
        <p className="mt-1 text-sm text-muted">
          Each source of money: Square Checking, a card, a personal card used for the business, or
          cash.
        </p>
        <div className="mt-3 overflow-x-auto">
          <table className={tableClass}>
            <thead>
              <tr>
                <th className={th}>Name</th>
                <th className={th}>Type</th>
                <th className={th}>Last 4</th>
                <th className={th}>CSV mapping</th>
                <th className={th} />
              </tr>
            </thead>
            <tbody>
              {accounts.map((a) => (
                <tr key={a.id} className={`${rowClass} ${a.active ? '' : 'opacity-50'}`}>
                  <td className={td}>{a.name}</td>
                  <td className={td}>{a.kind}</td>
                  <td className={`${td} font-mono`}>{a.last4 ?? '—'}</td>
                  <td className={td}>
                    {a.csvMapping ? 'saved' : <span className="text-faint">not yet</span>}
                  </td>
                  <td className={td}>
                    <form action={setAccountActiveAction.bind(null, a.id, !a.active)}>
                      <SubmitButton className="link-neon text-sm">
                        {a.active ? 'Deactivate' : 'Reactivate'}
                      </SubmitButton>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <ActionForm
          action={createAccountAction}
          resetOnOk
          className="panel mt-4 flex flex-wrap items-end gap-3 p-4 text-sm"
        >
          <label>
            <span className="field-label mb-1">Name</span>
            <input
              name="name"
              required
              maxLength={100}
              placeholder="Square Checking"
              className="field-input"
            />
          </label>
          <label>
            <span className="field-label mb-1">Type</span>
            <select name="kind" defaultValue="card" className="field-select">
              <option value="bank">Bank</option>
              <option value="card">Card</option>
              <option value="cash">Cash</option>
            </select>
          </label>
          <label>
            <span className="field-label mb-1">Last 4 (optional)</span>
            <input
              name="last4"
              inputMode="numeric"
              pattern="\d{4}"
              maxLength={4}
              className="field-input !w-24"
            />
          </label>
          <SubmitButton>Add account</SubmitButton>
        </ActionForm>
      </section>

      <section>
        <h2 className="font-display text-xl tracking-wide text-bone">Recent imports</h2>
        <div className="mt-3 overflow-x-auto">
          <table className={tableClass}>
            <thead>
              <tr>
                <th className={th}>When</th>
                <th className={th}>Account</th>
                <th className={th}>File</th>
                <th className={thNum}>Rows</th>
                <th className={thNum}>New</th>
              </tr>
            </thead>
            <tbody>
              {imports.length === 0 && (
                <tr className={rowClass}>
                  <td className={`${td} text-muted`} colSpan={5}>
                    Nothing imported yet.
                  </td>
                </tr>
              )}
              {imports.map((i) => (
                <tr key={i.id} className={rowClass}>
                  <td className={`${td} whitespace-nowrap`}>
                    {i.createdAt.toLocaleString('en-US', { timeZone: 'America/Chicago' })}
                  </td>
                  <td className={td}>{i.accountName}</td>
                  <td className={td}>
                    {i.filename} <span className="text-faint">({i.format})</span>
                  </td>
                  <td className={tdNum}>{i.rowCount}</td>
                  <td className={tdNum}>{i.importedCount}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  )
}
