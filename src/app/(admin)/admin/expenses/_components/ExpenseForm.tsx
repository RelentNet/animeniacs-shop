'use client'

import { StatusLine, SubmitButton } from '@/app/(admin)/admin/_components/ui'
import type { ActionState, Option } from '@/app/(admin)/admin/_components/ui-classes'
import { suggestCon } from '@/lib/expenses/cons'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { useFormState } from 'react-dom'
import { createExpenseAction } from '../actions'

export interface ConOption extends Option {
  startDate: string
  endDate: string
}

export interface ExpenseFormValues {
  spentOn: string
  amount: string
  vendor: string
  categoryId: string
  conId: string
  accountId: string
  note: string
}

interface Props {
  categories: Option[]
  cons: ConOption[]
  accounts: Option[]
  initial?: Partial<ExpenseFormValues>
  /** Edit mode: a bound update action. Omit for the create form. */
  updateAction?: (prev: ActionState, form: FormData) => Promise<ActionState>
}

function today(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date())
}

/**
 * Manual expense form (cash, Venmo, anything not on a statement). In create mode
 * the expense is saved by a server action first, then an optional receipt is
 * POSTed to the admin-only receipt route (uploads bypass the 1 MB server-action
 * body limit). The con is suggested from the date until the user picks one.
 */
export function ExpenseForm({ categories, cons, accounts, initial, updateAction }: Props) {
  const router = useRouter()
  const [spentOn, setSpentOn] = useState(initial?.spentOn ?? today())
  const [conId, setConId] = useState(initial?.conId ?? suggestCon(spentOn, cons) ?? '')
  const [conTouched, setConTouched] = useState(!!updateAction)
  const [state, setState] = useState<ActionState>({})
  const [busy, setBusy] = useState(false)
  const [editState, editAction] = useFormState<ActionState, FormData>(
    updateAction ?? (async () => ({})),
    {}
  )

  function onDate(v: string) {
    setSpentOn(v)
    if (!conTouched) setConId(suggestCon(v, cons) ?? '')
  }

  async function onCreate(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget
    const fd = new FormData(form)
    const file = fd.get('receipt')
    fd.delete('receipt')
    setBusy(true)
    setState({})
    try {
      const res = await createExpenseAction(fd)
      if (res.error || !res.expenseId) {
        setState({ error: res.error ?? 'Could not save.' })
        return
      }
      if (file instanceof File && file.size > 0) {
        const up = new FormData()
        up.set('file', file)
        const r = await fetch(`/admin/expenses/${res.expenseId}/receipt`, {
          method: 'POST',
          body: up
        })
        if (!r.ok) {
          const body = (await r.json().catch(() => ({}))) as { error?: string }
          setState({
            error: `Expense saved, but the receipt failed: ${body.error ?? r.statusText}. Add it from the expense page.`
          })
          router.refresh()
          return
        }
      }
      setState({ ok: res.ok })
      form.reset()
      setSpentOn(today())
      setConId(suggestCon(today(), cons) ?? '')
      setConTouched(false)
      router.refresh()
    } finally {
      setBusy(false)
    }
  }

  const label = 'field-label mb-1'
  return (
    <form
      onSubmit={updateAction ? undefined : onCreate}
      action={updateAction ? editAction : undefined}
      className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
    >
      <label>
        <span className={label}>Date</span>
        <input
          name="spentOn"
          type="date"
          required
          value={spentOn}
          onChange={(e) => onDate(e.target.value)}
          className="field-input"
        />
      </label>
      <label>
        <span className={label}>Amount ($)</span>
        <input
          name="amount"
          inputMode="decimal"
          required
          placeholder="0.00"
          defaultValue={initial?.amount}
          className="field-input"
        />
      </label>
      <label>
        <span className={label}>Vendor</span>
        <input
          name="vendor"
          required
          maxLength={200}
          defaultValue={initial?.vendor}
          className="field-input"
        />
      </label>
      <label>
        <span className={label}>Category</span>
        <select
          name="categoryId"
          required
          defaultValue={initial?.categoryId ?? ''}
          className="field-select"
        >
          <option value="" disabled>
            Pick…
          </option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        <span className={label}>Con (optional)</span>
        <select
          name="conId"
          value={conId}
          onChange={(e) => {
            setConId(e.target.value)
            setConTouched(true)
          }}
          className="field-select"
        >
          <option value="">— none —</option>
          {cons.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name} ({c.startDate})
            </option>
          ))}
        </select>
      </label>
      <label>
        <span className={label}>Paid from (optional)</span>
        <select name="accountId" defaultValue={initial?.accountId ?? ''} className="field-select">
          <option value="">Cash / other</option>
          {accounts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
      </label>
      <label className="sm:col-span-2">
        <span className={label}>Note</span>
        <input name="note" maxLength={2000} defaultValue={initial?.note} className="field-input" />
      </label>
      {!updateAction && (
        <label className="sm:col-span-2">
          <span className={label}>Receipt (photo or PDF, optional)</span>
          <input
            name="receipt"
            type="file"
            accept="image/*,application/pdf"
            className="block w-full text-sm text-muted file:mr-3 file:rounded file:border-0 file:bg-wall-2 file:px-3 file:py-2 file:text-bone"
          />
        </label>
      )}
      <div className="flex items-end gap-3 sm:col-span-2">
        {updateAction ? (
          <SubmitButton>Save changes</SubmitButton>
        ) : (
          <button type="submit" disabled={busy} className="btn-neon">
            {busy ? 'Saving…' : 'Add expense'}
          </button>
        )}
      </div>
      <div className="sm:col-span-2 lg:col-span-4">
        <StatusLine state={updateAction ? editState : state} />
      </div>
    </form>
  )
}
