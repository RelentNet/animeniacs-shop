'use client'

import { useEffect, useRef } from 'react'
import { useFormState, useFormStatus } from 'react-dom'
import type { ActionState } from './ui-classes'

export function StatusLine({ state }: { state: ActionState }): JSX.Element | null {
  if (state.error) return <p className="alert alert-error mt-3">{state.error}</p>
  if (state.ok) return <p className="alert alert-ok mt-3">{state.ok}</p>
  return null
}

export function SubmitButton({
  children,
  pending: pendingLabel,
  className = 'btn-neon'
}: {
  children: React.ReactNode
  pending?: string
  className?: string
}): JSX.Element {
  const { pending } = useFormStatus()
  return (
    <button type="submit" disabled={pending} className={className}>
      {pending ? (pendingLabel ?? 'Saving…') : children}
    </button>
  )
}

/** A submit button that asks for confirmation first (deletes). */
export function ConfirmButton({
  message,
  children,
  className = 'text-sm text-red-400 hover:text-red-300'
}: {
  message: string
  children: React.ReactNode
  className?: string
}): JSX.Element {
  return (
    <button
      type="submit"
      className={className}
      onClick={(e) => {
        if (!window.confirm(message)) e.preventDefault()
      }}
    >
      {children}
    </button>
  )
}

/**
 * A form bound to a `(prev, form) => ActionState` server action, showing its
 * ok/error message. Lets server pages render simple admin forms without a
 * bespoke client component each. `resetOnOk` clears the inputs after a success.
 */
export function ActionForm({
  action,
  children,
  className,
  resetOnOk = false,
  compact = false
}: {
  action: (prev: ActionState, form: FormData) => Promise<ActionState>
  children: React.ReactNode
  className?: string
  resetOnOk?: boolean
  compact?: boolean
}): JSX.Element {
  const [state, formAction] = useFormState<ActionState, FormData>(action, {})
  const ref = useRef<HTMLFormElement>(null)
  useEffect(() => {
    if (resetOnOk && state.ok) ref.current?.reset()
  }, [state, resetOnOk])
  return (
    <form ref={ref} action={formAction} className={className}>
      {children}
      {compact ? (
        state.error ? (
          <span className="text-sm text-red-400">{state.error}</span>
        ) : state.ok ? (
          <span className="text-sm text-neon-soft">{state.ok}</span>
        ) : null
      ) : (
        <StatusLine state={state} />
      )}
    </form>
  )
}
