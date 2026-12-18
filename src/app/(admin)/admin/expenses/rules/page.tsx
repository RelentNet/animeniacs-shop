import { ActionForm, ConfirmButton, SubmitButton } from '@/app/(admin)/admin/_components/ui'
import { rowClass, tableClass, td, th } from '@/app/(admin)/admin/_components/ui-classes'
import { listCategories, listRules } from '@/lib/db/queries/expenses'
import type { Route } from 'next'
import Link from 'next/link'
import { createRuleAction, deleteRuleAction } from '../actions'

export const dynamic = 'force-dynamic'

export const metadata = { title: 'Vendor rules — Animeniacs admin' }

export default async function RulesPage() {
  const [rules, categories] = await Promise.all([listRules(), listCategories()])
  return (
    <div className="space-y-8">
      <div>
        <p className="eyebrow">
          <Link href={'/admin/expenses' as Route} className="link-neon">
            Expenses
          </Link>
        </p>
        <h1 className="mt-2 font-display text-3xl tracking-wide text-bone">Vendor rules</h1>
        <p className="mt-2 max-w-3xl text-sm text-muted">
          When a statement row’s description contains the text, the import preview fills in the
          category — or marks the row Ignore. Matching ignores case and punctuation; the longest
          matching text wins. Rules are also created from the preview with “always do this”.
        </p>
      </div>

      <ActionForm
        action={createRuleAction}
        resetOnOk
        className="panel flex flex-wrap items-end gap-3 p-4 text-sm"
      >
        <label>
          <span className="field-label mb-1">Description contains</span>
          <input
            name="matchText"
            required
            minLength={2}
            maxLength={100}
            placeholder="MARRIOTT"
            className="field-input"
          />
        </label>
        <label>
          <span className="field-label mb-1">Then</span>
          <select name="action" defaultValue="categorize" className="field-select">
            <option value="categorize">Set category</option>
            <option value="ignore">Ignore the row</option>
          </select>
        </label>
        <label>
          <span className="field-label mb-1">Category</span>
          <select name="categoryId" defaultValue="" className="field-select">
            <option value="">— (for Ignore) —</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <SubmitButton>Add rule</SubmitButton>
      </ActionForm>

      <div className="overflow-x-auto">
        <table className={tableClass}>
          <thead>
            <tr>
              <th className={th}>Description contains</th>
              <th className={th}>Then</th>
              <th className={th} />
            </tr>
          </thead>
          <tbody>
            {rules.length === 0 && (
              <tr className={rowClass}>
                <td className={`${td} text-muted`} colSpan={3}>
                  No rules yet.
                </td>
              </tr>
            )}
            {rules.map((r) => (
              <tr key={r.id} className={rowClass}>
                <td className={`${td} font-mono text-bone`}>{r.matchText}</td>
                <td className={td}>
                  {r.action === 'ignore' ? (
                    <span className="text-faint">Ignore</span>
                  ) : (
                    (r.categoryName ?? '—')
                  )}
                </td>
                <td className={td}>
                  <form action={deleteRuleAction.bind(null, r.id)}>
                    <ConfirmButton message={`Delete the rule for “${r.matchText}”?`}>
                      Delete
                    </ConfirmButton>
                  </form>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
