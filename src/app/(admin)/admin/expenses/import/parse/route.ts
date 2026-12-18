import { requireAdmin } from '@/lib/auth/require-admin'
import { listCons } from '@/lib/db/queries/cons'
import {
  CsvMappingSchema,
  existingFingerprints,
  getAccount,
  listRules,
  saveAccountMapping
} from '@/lib/db/queries/expenses'
import type { CsvMapping } from '@/lib/db/schema'
import { suggestCon } from '@/lib/expenses/cons'
import { detectHeader, parseCsv } from '@/lib/expenses/csv'
import { fingerprintRows } from '@/lib/expenses/fingerprint'
import {
  MAX_STATEMENT_BYTES,
  MAX_STATEMENT_ROWS,
  type ParseResponse,
  type PreviewRow
} from '@/lib/expenses/import-types'
import { looksLikeOfx, parseOfx } from '@/lib/expenses/ofx'
import { applyRules } from '@/lib/expenses/rules'
import type { ParseResult } from '@/lib/expenses/types'
import { NextResponse } from 'next/server'

// Route handlers are NOT covered by the (admin) layout gate — check here.
export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

function reply(body: ParseResponse, status = 200) {
  return NextResponse.json(body, { status })
}

const clip = (s: string) => s.slice(0, 120)

/**
 * Parse an uploaded statement IN MEMORY (the file is never stored) and return a
 * preview: rules applied, con suggested, duplicates marked. CSV needs a column
 * mapping — sent with the upload the first time (then saved on the account) or
 * read from the account. The content is untrusted text and is only returned as
 * JSON strings, never as HTML.
 */
export async function POST(req: Request) {
  if (!(await requireAdmin())) return reply({ kind: 'error', error: 'Not authorized.' }, 403)
  if (Number(req.headers.get('content-length') ?? '0') > MAX_STATEMENT_BYTES + 64 * 1024) {
    return reply({ kind: 'error', error: 'Statements must be 5 MB or less.' }, 413)
  }
  let form: FormData
  try {
    form = await req.formData()
  } catch {
    return reply({ kind: 'error', error: 'Expected a file upload.' }, 400)
  }
  const file = form.get('file')
  const account = await getAccount(String(form.get('accountId') ?? ''))
  if (!account) return reply({ kind: 'error', error: 'Pick an account first.' }, 400)
  if (!(file instanceof File) || file.size === 0) {
    return reply({ kind: 'error', error: 'Choose a CSV, OFX or QFX file.' }, 400)
  }
  if (file.size > MAX_STATEMENT_BYTES) {
    return reply({ kind: 'error', error: 'Statements must be 5 MB or less.' }, 413)
  }
  const filename = file.name.slice(0, 255) || 'statement'
  const text = new TextDecoder('utf-8').decode(await file.arrayBuffer())
  const isOfx = /\.(ofx|qfx)$/i.test(filename) || looksLikeOfx(text)

  let parsed: ParseResult
  let mappingSaved = false
  if (isOfx) {
    parsed = parseOfx(text)
  } else {
    let mapping: CsvMapping | null = account.csvMapping ?? null
    const sent = form.get('mapping')
    if (typeof sent === 'string' && sent) {
      let raw: unknown
      try {
        raw = JSON.parse(sent)
      } catch {
        raw = null
      }
      const m = CsvMappingSchema.safeParse(raw)
      if (!m.success) {
        return reply({ kind: 'error', error: m.error.issues[0]?.message ?? 'Bad mapping.' }, 400)
      }
      mapping = m.data
    }
    if (!mapping || form.get('remap') === '1') {
      const { headers, sample } = detectHeader(text)
      if (headers.length === 0) return reply({ kind: 'error', error: 'That CSV is empty.' }, 400)
      return reply({
        kind: 'mapping',
        filename,
        headers: headers.map(clip),
        sample: sample.map((r) => r.map(clip))
      })
    }
    parsed = parseCsv(text, mapping)
    if (parsed.rows.length > 0 && typeof sent === 'string' && sent) {
      await saveAccountMapping(account.id, mapping)
      mappingSaved = true
    }
  }

  if (parsed.rows.length === 0) {
    return reply(
      {
        kind: 'error',
        error: parsed.issues[0]?.message ?? 'No transactions found in that file.'
      },
      400
    )
  }
  if (parsed.rows.length > MAX_STATEMENT_ROWS) {
    return reply({ kind: 'error', error: `Too many rows (max ${MAX_STATEMENT_ROWS}).` }, 400)
  }

  const prints = fingerprintRows(parsed.rows)
  const [existing, rules, cons] = await Promise.all([
    existingFingerprints(account.id, prints),
    listRules(),
    listCons()
  ])
  const seen = new Set<string>()
  const suggested = applyRules(parsed.rows, rules)
  const rows: PreviewRow[] = suggested.map((r, i) => {
    const fingerprint = prints[i] ?? ''
    const duplicate = existing.has(fingerprint) || seen.has(fingerprint)
    seen.add(fingerprint)
    return {
      fingerprint,
      externalId: r.externalId,
      postedOn: r.postedOn,
      description: r.description,
      amountCents: r.amountCents,
      duplicate,
      action: r.action,
      categoryId: r.categoryId,
      conId: r.amountCents < 0 ? suggestCon(r.postedOn, cons) : null,
      ruleId: r.ruleId
    }
  })

  return reply({
    kind: 'preview',
    filename,
    format: isOfx ? 'ofx' : 'csv',
    rows,
    issues: parsed.issues.slice(0, 50),
    mappingSaved
  })
}
