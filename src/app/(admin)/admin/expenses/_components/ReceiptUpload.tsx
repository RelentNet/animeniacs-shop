'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'

/** Upload a receipt to an existing expense via the admin-only receipt route. */
export function ReceiptUpload({ expenseId }: { expenseId: string }): JSX.Element {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok?: string; error?: string }>({})

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget
    const file = new FormData(form).get('file')
    if (!(file instanceof File) || file.size === 0) {
      setMsg({ error: 'Choose a photo or PDF first.' })
      return
    }
    setBusy(true)
    setMsg({})
    const fd = new FormData()
    fd.set('file', file)
    const r = await fetch(`/admin/expenses/${expenseId}/receipt`, { method: 'POST', body: fd })
    setBusy(false)
    if (!r.ok) {
      const body = (await r.json().catch(() => ({}))) as { error?: string }
      setMsg({ error: body.error ?? 'Upload failed.' })
      return
    }
    form.reset()
    setMsg({ ok: 'Receipt added.' })
    router.refresh()
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-wrap items-center gap-3 text-sm">
      <input
        name="file"
        type="file"
        accept="image/*,application/pdf"
        className="text-muted file:mr-3 file:rounded file:border-0 file:bg-wall-2 file:px-3 file:py-2 file:text-bone"
      />
      <button type="submit" disabled={busy} className="btn-ghost">
        {busy ? 'Uploading…' : 'Add receipt'}
      </button>
      {msg.ok && <span className="text-neon-soft">{msg.ok}</span>}
      {msg.error && <span className="text-red-400">{msg.error}</span>}
    </form>
  )
}
