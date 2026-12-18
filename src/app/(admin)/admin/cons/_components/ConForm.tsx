'use client'

import { StatusLine, SubmitButton } from '@/app/(admin)/admin/_components/ui'
import type { ActionState } from '@/app/(admin)/admin/_components/ui-classes'
import { useEffect, useRef } from 'react'
import { useFormState } from 'react-dom'

export interface ConFormValues {
  name: string
  startDate: string
  endDate: string
  city: string
  costOverride: string
  costsFinal: boolean
  notes: string
}

/** Create/edit a con. Overlapping dates are refused server-side. */
export function ConForm({
  action,
  initial,
  submitLabel,
  resetOnOk = false
}: {
  action: (prev: ActionState, form: FormData) => Promise<ActionState>
  initial?: Partial<ConFormValues>
  submitLabel: string
  resetOnOk?: boolean
}) {
  const [state, formAction] = useFormState<ActionState, FormData>(action, {})
  const ref = useRef<HTMLFormElement>(null)
  useEffect(() => {
    if (resetOnOk && state.ok) ref.current?.reset()
  }, [state, resetOnOk])
  const label = 'field-label mb-1'
  return (
    <form ref={ref} action={formAction} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <label className="sm:col-span-2">
        <span className={label}>Name</span>
        <input
          name="name"
          required
          maxLength={200}
          defaultValue={initial?.name}
          className="field-input"
        />
      </label>
      <label>
        <span className={label}>Start</span>
        <input
          name="startDate"
          type="date"
          required
          defaultValue={initial?.startDate}
          className="field-input"
        />
      </label>
      <label>
        <span className={label}>End</span>
        <input
          name="endDate"
          type="date"
          required
          defaultValue={initial?.endDate}
          className="field-input"
        />
      </label>
      <label>
        <span className={label}>City</span>
        <input name="city" maxLength={200} defaultValue={initial?.city} className="field-input" />
      </label>
      <label>
        <span className={label}>Cost override ($, optional)</span>
        <input
          name="costOverride"
          inputMode="decimal"
          placeholder="blank = computed"
          defaultValue={initial?.costOverride}
          className="field-input"
        />
      </label>
      <label className="flex items-center gap-2 self-end pb-2 text-sm text-bone">
        <input type="checkbox" name="costsFinal" defaultChecked={initial?.costsFinal} />
        Costs final (stop using the minimum)
      </label>
      <label className="sm:col-span-2 lg:col-span-4">
        <span className={label}>Notes</span>
        <textarea
          name="notes"
          rows={2}
          maxLength={5000}
          defaultValue={initial?.notes}
          className="field-textarea"
        />
      </label>
      <div className="sm:col-span-2 lg:col-span-4">
        <SubmitButton>{submitLabel}</SubmitButton>
        <StatusLine state={state} />
      </div>
    </form>
  )
}
