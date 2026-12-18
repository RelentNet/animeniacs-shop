import type { CsvMapping } from '@/lib/db/schema'
import { parseMoneyToCents, parseStatementDate } from './money'
import type { ParseResult, ParsedTxn } from './types'

/**
 * PURE CSV handling for bank/card statement import. The file is untrusted text:
 * it is only ever split into strings here and never rendered as HTML.
 */

function detectDelimiter(text: string): string {
  const firstLines = text.split(/\r?\n/).slice(0, 5).join('\n')
  const counts: Record<string, number> = { ',': 0, ';': 0, '\t': 0 }
  let inQuotes = false
  for (const ch of firstLines) {
    if (ch === '"') inQuotes = !inQuotes
    else if (!inQuotes && ch in counts) counts[ch] = (counts[ch] ?? 0) + 1
  }
  if ((counts['\t'] ?? 0) > (counts[','] ?? 0)) return '\t'
  if ((counts[';'] ?? 0) > (counts[','] ?? 0)) return ';'
  return ','
}

/** RFC-4180 split: quoted fields, "" escapes, CR/LF/CRLF, newlines inside quotes. */
export function splitCsv(text: string): string[][] {
  const src = text.replace(/^﻿/, '')
  const delim = detectDelimiter(src)
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let inQuotes = false
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"'
          i++
        } else inQuotes = false
      } else field += ch
      continue
    }
    if (ch === '"') inQuotes = true
    else if (ch === delim) {
      row.push(field)
      field = ''
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++
      row.push(field)
      rows.push(row)
      row = []
      field = ''
    } else field += ch
  }
  if (field !== '' || row.length > 0) {
    row.push(field)
    rows.push(row)
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ''))
}

const norm = (h: string) => h.trim().toLowerCase()

/**
 * Guess the header row for the mapping screen: the first row whose non-empty
 * cell count equals the file's most common row width (skips bank preambles).
 */
export function detectHeader(text: string): { headers: string[]; sample: string[][] } {
  const rows = splitCsv(text)
  if (rows.length === 0) return { headers: [], sample: [] }
  const widths = new Map<number, number>()
  for (const r of rows) widths.set(r.length, (widths.get(r.length) ?? 0) + 1)
  const modal = [...widths.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0
  const idx = Math.max(
    0,
    rows.findIndex((r) => r.length === modal && r.every((c) => c.trim() !== ''))
  )
  return {
    headers: (rows[idx] ?? []).map((h) => h.trim()),
    sample: rows.slice(idx + 1, idx + 6)
  }
}

/** The columns a mapping needs, so we can find the header row by name. */
function mappedColumns(m: CsvMapping): string[] {
  return [m.date, m.description, m.amount, m.debit, m.credit].filter(
    (c): c is string => typeof c === 'string' && c.trim() !== ''
  )
}

/**
 * Parse statement rows with a saved column mapping — either ONE signed amount
 * column or separate debit (out) / credit (in) columns. `invertAmount` flips the
 * sign for card exports that list charges as positive. Bad rows are reported in
 * `issues`, never thrown; zero-amount rows are skipped.
 */
export function parseCsv(text: string, mapping: CsvMapping): ParseResult {
  const rows = splitCsv(text)
  const wanted = mappedColumns(mapping).map(norm)
  const headerIdx = rows.findIndex((r) => {
    const cells = r.map(norm)
    return wanted.every((w) => cells.includes(w))
  })
  if (headerIdx === -1) {
    return {
      rows: [],
      issues: [{ line: 1, message: 'Could not find the mapped columns in this file.' }]
    }
  }
  const header = (rows[headerIdx] ?? []).map(norm)
  const col = (name: string | undefined) => (name ? header.indexOf(norm(name)) : -1)
  const iDate = col(mapping.date)
  const iDesc = col(mapping.description)
  const iAmount = col(mapping.amount)
  const iDebit = col(mapping.debit)
  const iCredit = col(mapping.credit)
  const single = iAmount !== -1

  const out: ParsedTxn[] = []
  const issues: ParseResult['issues'] = []
  for (let r = headerIdx + 1; r < rows.length; r++) {
    const cells = rows[r] ?? []
    const line = r + 1
    const postedOn = parseStatementDate(cells[iDate] ?? '', mapping.dateFormat)
    if (!postedOn) {
      issues.push({ line, message: `Unreadable date "${(cells[iDate] ?? '').slice(0, 40)}"` })
      continue
    }
    let amount: number | null
    if (single) {
      amount = parseMoneyToCents(cells[iAmount])
    } else {
      const debit = (cells[iDebit] ?? '').trim()
      const credit = (cells[iCredit] ?? '').trim()
      const d = debit ? parseMoneyToCents(debit) : null
      const c = credit ? parseMoneyToCents(credit) : null
      if (debit && d === null) amount = null
      else if (credit && c === null) amount = null
      else if (d === null && c === null) amount = null
      else amount = (c === null ? 0 : Math.abs(c)) - (d === null ? 0 : Math.abs(d))
    }
    if (amount === null) {
      issues.push({ line, message: 'Unreadable amount' })
      continue
    }
    if (mapping.invertAmount) amount = -amount
    if (amount === 0) continue
    const description = (cells[iDesc] ?? '').replace(/\s+/g, ' ').trim().slice(0, 500)
    out.push({
      postedOn,
      description: description || '(no description)',
      amountCents: amount,
      externalId: null
    })
  }
  return { rows: out, issues }
}
