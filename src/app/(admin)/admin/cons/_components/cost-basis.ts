import type { ConCostBasis } from '@/lib/expenses/con-cost'

/** Human label for how a con's cost was decided (spec §4.1 / R2). */
export function basisLabel(basis: ConCostBasis): string {
  switch (basis) {
    case 'override':
      return 'override'
    case 'final':
      return 'final (actual)'
    case 'floor':
      return 'minimum (costs not final)'
    case 'actual':
      return 'actual (above minimum)'
  }
}
