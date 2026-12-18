import { normalizeDescription } from './fingerprint'

/** PURE vendor-rule matching for the import preview (spec §3.2). */

export interface RuleLike {
  id: string
  matchText: string
  action: 'categorize' | 'ignore'
  categoryId: string | null
}

export type RowAction = 'expense' | 'ignore' | 'split' | 'later'

export interface RuleSuggestion {
  ruleId: string | null
  categoryId: string | null
  action: RowAction
}

/**
 * The rule whose text appears in the description (case/punctuation-insensitive).
 * The LONGEST match wins, so "AMAZON PRIME" beats "AMAZON"; ties keep list order.
 */
export function matchRule<R extends RuleLike>(description: string, rules: R[]): R | null {
  const hay = ` ${normalizeDescription(description)} `
  let best: R | null = null
  let bestLen = 0
  for (const r of rules) {
    const needle = normalizeDescription(r.matchText)
    if (!needle) continue
    if (hay.includes(needle) && needle.length > bestLen) {
      best = r
      bestLen = needle.length
    }
  }
  return best
}

/**
 * Suggested action + category for each row. Money OUT defaults to Expense, money
 * IN (deposits, transfers, refunds) to Ignore. An `ignore` rule always wins; a
 * `categorize` rule supplies the category.
 */
export function applyRules<T extends { description: string; amountCents: number }>(
  rows: T[],
  rules: RuleLike[]
): Array<T & RuleSuggestion> {
  return rows.map((row) => {
    const rule = matchRule(row.description, rules)
    const base: RowAction = row.amountCents < 0 ? 'expense' : 'ignore'
    if (rule?.action === 'ignore') {
      return { ...row, ruleId: rule.id, categoryId: null, action: 'ignore' as const }
    }
    return {
      ...row,
      ruleId: rule?.id ?? null,
      categoryId: rule?.categoryId ?? null,
      action: base
    }
  })
}

/** A sensible default "match text" for an "always do this" rule. */
export function suggestMatchText(description: string): string {
  const words = normalizeDescription(description)
    .split(' ')
    .filter((w) => w.length > 1 && !/^\d+$/.test(w))
  return words.slice(0, 2).join(' ')
}
