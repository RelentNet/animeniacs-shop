/** One statement row after parsing (CSV or OFX), before dedupe/rules. */
export interface ParsedTxn {
  postedOn: string // 'YYYY-MM-DD'
  description: string
  amountCents: number // signed: money out < 0, money in > 0
  externalId: string | null // OFX FITID; null for CSV
}

export interface ParseIssue {
  line: number
  message: string
}

export interface ParseResult {
  rows: ParsedTxn[]
  issues: ParseIssue[]
}
