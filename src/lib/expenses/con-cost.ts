/**
 * PURE con cost (spec §4.1, R2, R6):
 *
 *   cost = override ?? (costsFinal ? actual : max(default, actual))
 *   actual = Σ con-cost-category expenses tagged to the con + Σ its mileage value
 *
 * Vehicle method (R6): under `mileage` (the default) Fuel expenses are left out
 * and mileage value counts; under `actual` Fuel counts and mileage value is left
 * out — never both, or the same driving is charged twice.
 */

export type VehicleMethod = 'mileage' | 'actual'

export interface ConCostExpense {
  amountCents: number
  countsConCost: boolean
  isFuel: boolean
}

export interface ConCostInput {
  overrideCents: number | null
  costsFinal: boolean
  defaultCents: number
  expenses: ConCostExpense[]
  mileageCents: number
  vehicleMethod: VehicleMethod
}

export type ConCostBasis = 'override' | 'final' | 'floor' | 'actual'

export interface ConCostResult {
  /** Con-cost expenses that count under the current vehicle method. */
  expensesCents: number
  /** Fuel left out because mileage is in use. */
  fuelExcludedCents: number
  /** Mileage value that counts (0 under `actual`). */
  mileageCents: number
  actualCents: number
  costCents: number
  basis: ConCostBasis
}

export function conCost(input: ConCostInput): ConCostResult {
  let expensesCents = 0
  let fuelExcludedCents = 0
  for (const e of input.expenses) {
    if (!e.countsConCost) continue
    if (e.isFuel && input.vehicleMethod === 'mileage') {
      fuelExcludedCents += e.amountCents
      continue
    }
    expensesCents += e.amountCents
  }
  const mileageCents = input.vehicleMethod === 'mileage' ? input.mileageCents : 0
  const actualCents = expensesCents + mileageCents
  let costCents: number
  let basis: ConCostBasis
  if (input.overrideCents !== null && input.overrideCents !== undefined) {
    costCents = input.overrideCents
    basis = 'override'
  } else if (input.costsFinal) {
    costCents = actualCents
    basis = 'final'
  } else if (actualCents >= input.defaultCents) {
    costCents = actualCents
    basis = 'actual'
  } else {
    costCents = input.defaultCents
    basis = 'floor'
  }
  return { expensesCents, fuelExcludedCents, mileageCents, actualCents, costCents, basis }
}

export const DEFAULT_CON_COST_CENTS = 200_000
