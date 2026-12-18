import type { RowAction } from './rules'
import type { ParseIssue } from './types'

/** Wire types shared by the import route handlers and the import wizard. */

export interface PreviewRow {
  fingerprint: string
  externalId: string | null
  postedOn: string
  description: string
  amountCents: number
  /** Already imported for this account (or repeated in this file) — skipped on save. */
  duplicate: boolean
  action: RowAction
  categoryId: string | null
  conId: string | null
  ruleId: string | null
}

export type ParseResponse =
  | {
      kind: 'mapping'
      filename: string
      headers: string[]
      sample: string[][]
    }
  | {
      kind: 'preview'
      filename: string
      format: 'csv' | 'ofx'
      rows: PreviewRow[]
      issues: ParseIssue[]
      mappingSaved: boolean
    }
  | { kind: 'error'; error: string }

export interface CommitResponse {
  error?: string
  imported?: number
  duplicates?: number
  expensesCreated?: number
  rulesCreated?: number
}

export const MAX_STATEMENT_BYTES = 5 * 1024 * 1024
export const MAX_STATEMENT_ROWS = 5000
