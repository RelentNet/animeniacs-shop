'use client'

import type { Option } from '@/app/(admin)/admin/_components/ui-classes'
import type { CommitResponse, ParseResponse, PreviewRow } from '@/lib/expenses/import-types'
import { formatMoney, parseMoneyToCents } from '@/lib/expenses/money'
import type { RowAction } from '@/lib/expenses/rules'
import { suggestMatchText } from '@/lib/expenses/rules'
import { useRouter } from 'next/navigation'
import { useMemo, useState } from 'react'

export interface WizardAccount extends Option {
  hasMapping: boolean
}

interface SplitDraft {
  amount: string
  categoryId: string // '' = personal (not an expense)
  conId: string
}

interface RowDraft extends PreviewRow {
  vendor: string
  always: boolean
  ruleText: string
  splits: SplitDraft[]
}

interface MappingDraft {
  date: string
  description: string
  mode: 'single' | 'split'
  amount: string
  debit: string
  credit: string
  dateFormat: 'auto' | 'mdy' | 'dmy' | 'ymd'
  invertAmount: boolean
}

type Step =
  | { name: 'choose' }
  | { name: 'mapping'; headers: string[]; sample: string[][] }
  | {
      name: 'preview'
      format: 'csv' | 'ofx'
      filename: string
      issues: { line: number; message: string }[]
      mappingSaved: boolean
    }
  | { name: 'done'; result: CommitResponse }

function guess(headers: string[], ...needles: string[]): string {
  const lower = headers.map((h) => h.toLowerCase())
  for (const n of needles) {
    const i = lower.findIndex((h) => h.includes(n))
    if (i !== -1) return headers[i] ?? ''
  }
  return ''
}

/**
 * Statement import: account → upload → (first time) map CSV columns → preview
 * with suggestions → save. Parsing happens server-side in memory; this
 * component only ever renders the parsed strings as React text (never HTML).
 */
export function ImportWizard({
  accounts,
  categories,
  cons
}: {
  accounts: WizardAccount[]
  categories: Option[]
  cons: Option[]
}) {
  const router = useRouter()
  const [pickedAccountId, setAccountId] = useState(accounts[0]?.id ?? '')
  // The account list can change under us (first account added on this page,
  // or the picked one deactivated): fall back to the first one listed.
  const accountId = accounts.some((a) => a.id === pickedAccountId)
    ? pickedAccountId
    : (accounts[0]?.id ?? '')
  const [file, setFile] = useState<File | null>(null)
  const [step, setStep] = useState<Step>({ name: 'choose' })
  const [rows, setRows] = useState<RowDraft[]>([])
  const [mapping, setMapping] = useState<MappingDraft | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [showDuplicates, setShowDuplicates] = useState(false)

  async function upload(opts: { mapping?: MappingDraft; remap?: boolean } = {}) {
    if (!file || !accountId) {
      setError('Pick an account and a file.')
      return
    }
    setBusy(true)
    setError(null)
    const fd = new FormData()
    fd.set('file', file)
    fd.set('accountId', accountId)
    if (opts.remap) fd.set('remap', '1')
    if (opts.mapping) {
      const m = opts.mapping
      fd.set(
        'mapping',
        JSON.stringify({
          date: m.date,
          description: m.description,
          ...(m.mode === 'single' ? { amount: m.amount } : { debit: m.debit, credit: m.credit }),
          dateFormat: m.dateFormat,
          invertAmount: m.invertAmount
        })
      )
    }
    try {
      const r = await fetch('/admin/expenses/import/parse', { method: 'POST', body: fd })
      const body = (await r.json()) as ParseResponse
      if (body.kind === 'error') {
        setError(body.error)
      } else if (body.kind === 'mapping') {
        const h = body.headers
        setMapping({
          date: guess(h, 'posting date', 'post date', 'date'),
          description: guess(h, 'description', 'details', 'payee', 'name', 'memo'),
          mode: guess(h, 'debit') && guess(h, 'credit') ? 'split' : 'single',
          amount: guess(h, 'amount'),
          debit: guess(h, 'debit', 'withdrawal'),
          credit: guess(h, 'credit', 'deposit'),
          dateFormat: 'auto',
          invertAmount: false
        })
        setStep({ name: 'mapping', headers: h, sample: body.sample })
      } else {
        setRows(
          body.rows.map((row) => ({
            ...row,
            action: row.duplicate ? 'ignore' : row.action,
            vendor: row.description,
            always: false,
            ruleText: suggestMatchText(row.description),
            splits: [
              { amount: '', categoryId: row.categoryId ?? '', conId: row.conId ?? '' },
              { amount: '', categoryId: '', conId: '' }
            ]
          }))
        )
        setStep({
          name: 'preview',
          format: body.format,
          filename: body.filename,
          issues: body.issues,
          mappingSaved: body.mappingSaved
        })
      }
    } catch {
      setError('Upload failed — check the file and try again.')
    } finally {
      setBusy(false)
    }
  }

  function patch(i: number, p: Partial<RowDraft>) {
    setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...p } : r)))
  }

  const fresh = rows.filter((r) => !r.duplicate)
  const counts = useMemo(() => {
    const c = { expense: 0, ignore: 0, split: 0, later: 0, duplicate: 0 }
    for (const r of rows) {
      if (r.duplicate) c.duplicate++
      else c[r.action]++
    }
    return c
  }, [rows])

  function buildPayload(): { error?: string; body?: unknown } {
    if (step.name !== 'preview') return { error: 'Nothing to save.' }
    const out = []
    for (const r of rows) {
      const base = {
        fingerprint: r.fingerprint,
        externalId: r.externalId,
        postedOn: r.postedOn,
        description: r.description,
        amountCents: r.amountCents,
        conId: r.conId || null,
        vendor: r.vendor.trim() || null,
        note: null
      }
      if (r.duplicate) {
        out.push({ ...base, action: 'ignore', categoryId: null })
        continue
      }
      if (r.action === 'expense' && !r.categoryId) {
        return { error: `Pick a category for “${r.description}” (${r.postedOn}).` }
      }
      let splits:
        | Array<{
            amountCents: number
            categoryId: string | null
            conId: string | null
            note: null
          }>
        | undefined
      if (r.action === 'split') {
        splits = []
        for (const s of r.splits) {
          if (!s.amount.trim()) continue
          const cents = parseMoneyToCents(s.amount)
          if (cents === null || cents <= 0)
            return { error: `Bad split amount on “${r.description}”.` }
          splits.push({
            amountCents: cents,
            categoryId: s.categoryId || null,
            conId: s.conId || null,
            note: null
          })
        }
        const sum = splits.reduce((t, s) => t + s.amountCents, 0)
        if (sum !== Math.abs(r.amountCents)) {
          return {
            error: `Split lines for “${r.description}” add up to ${formatMoney(sum)}, not ${formatMoney(Math.abs(r.amountCents))}.`
          }
        }
      }
      let rule = null
      if (r.always && (r.action === 'expense' || r.action === 'ignore')) {
        if (r.ruleText.trim().length < 2)
          return { error: `Rule text for “${r.description}” is too short.` }
        rule =
          r.action === 'ignore'
            ? { matchText: r.ruleText.trim(), action: 'ignore', categoryId: null }
            : { matchText: r.ruleText.trim(), action: 'categorize', categoryId: r.categoryId }
      }
      out.push({
        ...base,
        action: r.action,
        categoryId: r.action === 'expense' ? r.categoryId : null,
        splits,
        rule
      })
    }
    return {
      body: { accountId, filename: step.filename, format: step.format, rows: out }
    }
  }

  async function save() {
    const { error: err, body } = buildPayload()
    if (err) {
      setError(err)
      return
    }
    setBusy(true)
    setError(null)
    try {
      const r = await fetch('/admin/expenses/import/commit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      })
      const result = (await r.json()) as CommitResponse
      if (!r.ok || result.error) {
        setError(result.error ?? 'Could not save.')
        return
      }
      setStep({ name: 'done', result })
      router.refresh()
    } catch {
      setError('Save failed — nothing was imported. Try again.')
    } finally {
      setBusy(false)
    }
  }

  function reset() {
    setStep({ name: 'choose' })
    setRows([])
    setFile(null)
    setError(null)
  }

  const label = 'field-label mb-1'
  const sel = 'field-select !w-auto !py-1 text-sm'

  if (accounts.length === 0) {
    return <p className="text-muted">Add an account above before importing.</p>
  }

  return (
    <div className="space-y-4">
      {error && <p className="alert alert-error">{error}</p>}

      {step.name === 'choose' && (
        <div className="flex flex-wrap items-end gap-3">
          <label>
            <span className={label}>Account</span>
            <select
              value={accountId}
              onChange={(e) => setAccountId(e.target.value)}
              className="field-select"
            >
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                  {a.hasMapping ? '' : ' (CSV not mapped yet)'}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className={label}>Statement (CSV, OFX or QFX · max 5 MB)</span>
            <input
              type="file"
              accept=".csv,.ofx,.qfx,text/csv"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              className="block text-sm text-muted file:mr-3 file:rounded file:border-0 file:bg-wall-2 file:px-3 file:py-2 file:text-bone"
            />
          </label>
          <button
            type="button"
            disabled={busy || !file}
            onClick={() => upload()}
            className="btn-neon"
          >
            {busy ? 'Reading…' : 'Preview'}
          </button>
          {accounts.find((a) => a.id === accountId)?.hasMapping && (
            <button
              type="button"
              disabled={busy || !file}
              onClick={() => upload({ remap: true })}
              className="btn-ghost"
            >
              Re-map CSV columns
            </button>
          )}
        </div>
      )}

      {step.name === 'mapping' && mapping && (
        <div className="panel space-y-4 p-4">
          <p className="text-sm text-muted">
            First import for this account: tell us which columns hold what. The mapping is saved on
            the account, so next time this step is skipped.
          </p>
          <div className="overflow-x-auto">
            <table className="border-collapse text-xs">
              <thead>
                <tr>
                  {step.headers.map((h, i) => (
                    // biome-ignore lint/suspicious/noArrayIndexKey: header order is stable
                    <th key={i} className="border border-line px-2 py-1 text-left text-bone">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {step.sample.map((r, i) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: sample rows are static
                  <tr key={i}>
                    {r.map((c, j) => (
                      // biome-ignore lint/suspicious/noArrayIndexKey: static cells
                      <td key={j} className="border border-line px-2 py-1 text-muted">
                        {c}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap items-end gap-3 text-sm">
            {(
              [
                ['date', 'Date column'],
                ['description', 'Description column']
              ] as const
            ).map(([k, l]) => (
              <label key={k}>
                <span className={label}>{l}</span>
                <select
                  value={mapping[k]}
                  onChange={(e) => setMapping({ ...mapping, [k]: e.target.value })}
                  className="field-select"
                >
                  <option value="">Pick…</option>
                  {step.headers.map((h) => (
                    <option key={h} value={h}>
                      {h}
                    </option>
                  ))}
                </select>
              </label>
            ))}
            <label>
              <span className={label}>Amounts are in</span>
              <select
                value={mapping.mode}
                onChange={(e) =>
                  setMapping({ ...mapping, mode: e.target.value as MappingDraft['mode'] })
                }
                className="field-select"
              >
                <option value="single">One amount column</option>
                <option value="split">Separate debit / credit columns</option>
              </select>
            </label>
            {(mapping.mode === 'single'
              ? ([['amount', 'Amount column']] as const)
              : ([
                  ['debit', 'Debit (money out)'],
                  ['credit', 'Credit (money in)']
                ] as const)
            ).map(([k, l]) => (
              <label key={k}>
                <span className={label}>{l}</span>
                <select
                  value={mapping[k]}
                  onChange={(e) => setMapping({ ...mapping, [k]: e.target.value })}
                  className="field-select"
                >
                  <option value="">Pick…</option>
                  {step.headers.map((h) => (
                    <option key={h} value={h}>
                      {h}
                    </option>
                  ))}
                </select>
              </label>
            ))}
            <label>
              <span className={label}>Date format</span>
              <select
                value={mapping.dateFormat}
                onChange={(e) =>
                  setMapping({
                    ...mapping,
                    dateFormat: e.target.value as MappingDraft['dateFormat']
                  })
                }
                className="field-select"
              >
                <option value="auto">Auto-detect</option>
                <option value="mdy">MM/DD/YYYY</option>
                <option value="dmy">DD/MM/YYYY</option>
                <option value="ymd">YYYY-MM-DD</option>
              </select>
            </label>
            {mapping.mode === 'single' && (
              <label className="flex items-center gap-2 pb-2">
                <input
                  type="checkbox"
                  checked={mapping.invertAmount}
                  onChange={(e) => setMapping({ ...mapping, invertAmount: e.target.checked })}
                />
                Charges are positive numbers (flip signs)
              </label>
            )}
          </div>
          <div className="flex gap-3">
            <button
              type="button"
              disabled={busy}
              onClick={() => upload({ mapping })}
              className="btn-neon"
            >
              {busy ? 'Reading…' : 'Save mapping & preview'}
            </button>
            <button type="button" onClick={reset} className="btn-ghost">
              Cancel
            </button>
          </div>
        </div>
      )}

      {step.name === 'preview' && (
        <div className="space-y-3">
          <p className="text-sm text-muted">
            <span className="text-bone">{step.filename}</span> · {rows.length} rows ·{' '}
            {counts.expense} expense · {counts.split} split · {counts.ignore} ignore ·{' '}
            {counts.later} later ·{' '}
            <span className="text-faint">{counts.duplicate} already imported (skipped)</span>
            {step.mappingSaved && ' · column mapping saved to the account'}
          </p>
          {step.issues.length > 0 && (
            <details className="alert alert-warn text-sm">
              <summary>{step.issues.length} row(s) could not be read and will be left out</summary>
              <ul className="mt-2 list-disc pl-5">
                {step.issues.map((i) => (
                  <li key={`${i.line}-${i.message}`}>
                    Line {i.line}: {i.message}
                  </li>
                ))}
              </ul>
            </details>
          )}
          {counts.duplicate > 0 && (
            <label className="flex items-center gap-2 text-sm text-muted">
              <input
                type="checkbox"
                checked={showDuplicates}
                onChange={(e) => setShowDuplicates(e.target.checked)}
              />
              Show already-imported rows
            </label>
          )}
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="text-left text-muted">
                  <th className="px-2 py-2 font-medium">Date</th>
                  <th className="px-2 py-2 font-medium">Description</th>
                  <th className="px-2 py-2 text-right font-medium">Amount</th>
                  <th className="px-2 py-2 font-medium">Do</th>
                  <th className="px-2 py-2 font-medium">Category / con</th>
                  <th className="px-2 py-2 font-medium">Always do this</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => {
                  if (r.duplicate && !showDuplicates) return null
                  const splitSum = r.splits.reduce(
                    (t, s) => t + (parseMoneyToCents(s.amount) ?? 0),
                    0
                  )
                  return (
                    <tr
                      key={r.fingerprint}
                      className={`border-t border-line align-top ${r.duplicate ? 'opacity-50' : ''}`}
                    >
                      <td className="whitespace-nowrap px-2 py-2 font-mono">{r.postedOn}</td>
                      <td className="px-2 py-2">
                        <div className="text-bone">{r.description}</div>
                        {r.ruleId && <div className="text-xs text-neon-soft">matched a rule</div>}
                        {!r.duplicate && r.action !== 'ignore' && (
                          <input
                            value={r.vendor}
                            onChange={(e) => patch(i, { vendor: e.target.value })}
                            maxLength={200}
                            aria-label="Vendor"
                            className="field-input mt-1 !py-1 text-xs"
                          />
                        )}
                      </td>
                      <td
                        className={`whitespace-nowrap px-2 py-2 text-right font-mono ${r.amountCents > 0 ? 'text-neon-soft' : ''}`}
                      >
                        {formatMoney(r.amountCents)}
                      </td>
                      <td className="px-2 py-2">
                        {r.duplicate ? (
                          <span className="text-faint">Duplicate</span>
                        ) : (
                          <select
                            value={r.action}
                            onChange={(e) => patch(i, { action: e.target.value as RowAction })}
                            className={sel}
                          >
                            <option value="expense">Expense</option>
                            <option value="ignore">Ignore</option>
                            <option value="split">Split</option>
                            <option value="later">Later</option>
                          </select>
                        )}
                      </td>
                      <td className="px-2 py-2">
                        {!r.duplicate && r.action === 'expense' && (
                          <div className="flex flex-wrap gap-2">
                            <select
                              value={r.categoryId ?? ''}
                              onChange={(e) => patch(i, { categoryId: e.target.value || null })}
                              className={sel}
                            >
                              <option value="">Category…</option>
                              {categories.map((c) => (
                                <option key={c.id} value={c.id}>
                                  {c.name}
                                </option>
                              ))}
                            </select>
                            <select
                              value={r.conId ?? ''}
                              onChange={(e) => patch(i, { conId: e.target.value || null })}
                              className={sel}
                            >
                              <option value="">No con</option>
                              {cons.map((c) => (
                                <option key={c.id} value={c.id}>
                                  {c.name}
                                </option>
                              ))}
                            </select>
                          </div>
                        )}
                        {!r.duplicate && r.action === 'split' && (
                          <div className="space-y-1">
                            {r.splits.map((s, k) => (
                              // biome-ignore lint/suspicious/noArrayIndexKey: split lines are positional
                              <div key={k} className="flex flex-wrap gap-2">
                                <input
                                  value={s.amount}
                                  inputMode="decimal"
                                  placeholder="$"
                                  aria-label="Split amount"
                                  onChange={(e) =>
                                    patch(i, {
                                      splits: r.splits.map((x, m) =>
                                        m === k ? { ...x, amount: e.target.value } : x
                                      )
                                    })
                                  }
                                  className="field-input !w-24 !py-1"
                                />
                                <select
                                  value={s.categoryId}
                                  onChange={(e) =>
                                    patch(i, {
                                      splits: r.splits.map((x, m) =>
                                        m === k ? { ...x, categoryId: e.target.value } : x
                                      )
                                    })
                                  }
                                  className={sel}
                                >
                                  <option value="">Personal (not an expense)</option>
                                  {categories.map((c) => (
                                    <option key={c.id} value={c.id}>
                                      {c.name}
                                    </option>
                                  ))}
                                </select>
                                <select
                                  value={s.conId}
                                  onChange={(e) =>
                                    patch(i, {
                                      splits: r.splits.map((x, m) =>
                                        m === k ? { ...x, conId: e.target.value } : x
                                      )
                                    })
                                  }
                                  className={sel}
                                >
                                  <option value="">No con</option>
                                  {cons.map((c) => (
                                    <option key={c.id} value={c.id}>
                                      {c.name}
                                    </option>
                                  ))}
                                </select>
                              </div>
                            ))}
                            <div className="flex items-center gap-3 text-xs">
                              <button
                                type="button"
                                className="link-neon"
                                onClick={() =>
                                  patch(i, {
                                    splits: [...r.splits, { amount: '', categoryId: '', conId: '' }]
                                  })
                                }
                              >
                                + line
                              </button>
                              <span
                                className={
                                  splitSum === Math.abs(r.amountCents)
                                    ? 'text-neon-soft'
                                    : 'text-faint'
                                }
                              >
                                {formatMoney(splitSum)} of {formatMoney(Math.abs(r.amountCents))}
                              </span>
                            </div>
                          </div>
                        )}
                      </td>
                      <td className="px-2 py-2">
                        {!r.duplicate && (r.action === 'expense' || r.action === 'ignore') && (
                          <div className="space-y-1">
                            <label className="flex items-center gap-1 text-xs text-muted">
                              <input
                                type="checkbox"
                                checked={r.always}
                                onChange={(e) => patch(i, { always: e.target.checked })}
                              />
                              {r.action === 'ignore' ? 'always ignore' : 'always this category'}
                            </label>
                            {r.always && (
                              <input
                                value={r.ruleText}
                                onChange={(e) => patch(i, { ruleText: e.target.value })}
                                aria-label="Description contains"
                                title="Description contains"
                                className="field-input !w-40 !py-1 text-xs"
                              />
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <div className="flex gap-3">
            <button
              type="button"
              disabled={busy || fresh.length === 0}
              onClick={save}
              className="btn-neon"
            >
              {busy ? 'Saving…' : `Save ${fresh.length} new row${fresh.length === 1 ? '' : 's'}`}
            </button>
            <button type="button" onClick={reset} className="btn-ghost">
              Start over
            </button>
          </div>
        </div>
      )}

      {step.name === 'done' && (
        <div className="space-y-3">
          <p className="alert alert-ok">
            Imported {step.result.imported} row(s): {step.result.expensesCreated} expense(s) created
            {step.result.rulesCreated ? `, ${step.result.rulesCreated} rule(s) saved` : ''}
            {step.result.duplicates ? ` · ${step.result.duplicates} duplicate(s) skipped` : ''}.
          </p>
          <button type="button" onClick={reset} className="btn-ghost">
            Import another
          </button>
        </div>
      )}
    </div>
  )
}
