/**
 * PURE: validate a Split — one statement charge becoming several expenses
 * (spec §3.2). The parts must be positive whole cents and add up EXACTLY to the
 * charge. Returns an error message, or null when valid.
 */
export function validateSplit(
  totalCents: number,
  parts: Array<{ amountCents: number }>
): string | null {
  const total = Math.abs(totalCents)
  if (parts.length === 0) return 'Add at least one split line.'
  for (const p of parts) {
    if (!Number.isSafeInteger(p.amountCents) || p.amountCents <= 0) {
      return 'Each split line needs a positive amount.'
    }
  }
  const sum = parts.reduce((s, p) => s + p.amountCents, 0)
  if (sum > total) return 'Split lines add up to more than the charge.'
  // A personal share is passed in as its own (ignored) part, so sums are exact.
  if (sum !== total) return 'Split lines must add up to the charge.'
  return null
}
