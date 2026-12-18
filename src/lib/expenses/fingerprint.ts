import { createHash } from 'node:crypto'
import type { ParsedTxn } from './types'

/** Uppercase, non-alphanumerics → single spaces. Stable across re-downloads. */
export function normalizeDescription(description: string): string {
  return description
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim()
}

/**
 * Dedupe key per row, aligned to the input order. The OFX FITID when present
 * (exact). Otherwise sha256 of `posted_on | amount | normalized description |
 * occurrence`, where `occurrence` counts identical rows earlier in the SAME file
 * — so two identical same-day charges both survive, while re-uploading the same
 * file (or an overlapping date range) yields the same keys and is skipped.
 */
export function fingerprintRows(rows: ParsedTxn[]): string[] {
  const seen = new Map<string, number>()
  return rows.map((r) => {
    if (r.externalId) return `fitid:${r.externalId}`
    const key = `${r.postedOn}|${r.amountCents}|${normalizeDescription(r.description)}`
    const occurrence = seen.get(key) ?? 0
    seen.set(key, occurrence + 1)
    return `h:${createHash('sha256').update(`${key}|${occurrence}`).digest('hex').slice(0, 40)}`
  })
}
