'use client'

import { ActionForm, SubmitButton } from '@/app/(admin)/admin/_components/ui'
import { formatMoney } from '@/lib/expenses/money'
import { useFormState } from 'react-dom'
import { type FindConsState, createConAction, findConsFromSalesAction } from '../actions'

/**
 * Proposes cons from past Mobile-location sales; the owner names each and
 * confirms, which creates the con (refused if it overlaps an existing one).
 */
export function FindCons({ mobileConfigured }: { mobileConfigured: boolean }) {
  const [state, run] = useFormState<FindConsState>(findConsFromSalesAction, {})
  if (!mobileConfigured) {
    return (
      <p className="text-sm text-muted">
        SQUARE_MOBILE_LOCATION_ID is not set, so sales can’t be read from the Mobile location.
      </p>
    )
  }
  const open = state.proposals?.filter((p) => !p.overlapsName) ?? []
  const taken = state.proposals?.filter((p) => p.overlapsName) ?? []
  return (
    <div className="space-y-4">
      <form action={run}>
        <SubmitButton className="btn-ghost" pending="Reading sales…">
          Find cons from sales
        </SubmitButton>
      </form>
      {state.error && <p className="alert alert-error">{state.error}</p>}
      {state.proposals && (
        <p className="text-sm text-muted">
          Scanned {state.scanned} Mobile sales → {state.proposals.length} proposed con
          {state.proposals.length === 1 ? '' : 's'} ({taken.length} already entered).
        </p>
      )}
      {open.map((p) => (
        <ActionForm
          key={p.startDate}
          action={createConAction}
          compact
          className="panel flex flex-wrap items-end gap-3 p-3 text-sm"
        >
          <div className="min-w-56">
            <div className="font-mono text-bone">
              {p.startDate}
              {p.endDate !== p.startDate ? ` → ${p.endDate}` : ''}
            </div>
            <div className="text-xs text-faint">
              {p.orderCount} orders · {formatMoney(p.salesCents)} · {p.saleDays} sale day
              {p.saleDays === 1 ? '' : 's'}
            </div>
          </div>
          <input type="hidden" name="startDate" value={p.startDate} />
          <input type="hidden" name="endDate" value={p.endDate} />
          <input
            name="name"
            required
            maxLength={200}
            placeholder="Con name"
            className="field-input !w-56"
          />
          <input name="city" maxLength={200} placeholder="City" className="field-input !w-40" />
          <SubmitButton className="btn-neon">Create con</SubmitButton>
        </ActionForm>
      ))}
      {taken.length > 0 && (
        <details className="text-sm text-muted">
          <summary>{taken.length} proposal(s) overlap cons you already entered</summary>
          <ul className="mt-2 list-disc pl-5">
            {taken.map((p) => (
              <li key={p.startDate}>
                {p.startDate} → {p.endDate} ({p.orderCount} orders) — {p.overlapsName}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  )
}
