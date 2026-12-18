import 'server-only'
import { addDays, dateInZone } from '@/lib/expenses/cons'
import type { SaleInstant } from '@/lib/expenses/cons'
import { getSquareClient } from '@/lib/square/client'

/**
 * READ-ONLY: completed orders at the Square "Mobile" (show/POS) location, as
 * (closedAt, pre-tax net) pairs — the input to "Find cons from sales" and the
 * con sheet's sales line. Uses the env-driven client (sandbox locally).
 * Net = total − tax − tip − service charges, in cents.
 */

function cents(m: unknown): number {
  const amount = (m as { amount?: unknown } | undefined)?.amount
  if (typeof amount === 'bigint') return Number(amount)
  if (typeof amount === 'number') return amount
  return 0
}

export function mobileLocationId(): string | null {
  return process.env.SQUARE_MOBILE_LOCATION_ID || null
}

export async function fetchMobileSales(range: {
  startAt?: string
  endAt?: string
}): Promise<SaleInstant[]> {
  const locationId = mobileLocationId()
  if (!locationId) throw new Error('SQUARE_MOBILE_LOCATION_ID is not set.')
  const client = getSquareClient()
  const out: SaleInstant[] = []
  let cursor: string | undefined
  do {
    const resp = await client.orders.search({
      locationIds: [locationId],
      query: {
        filter: {
          stateFilter: { states: ['COMPLETED'] },
          dateTimeFilter: {
            closedAt: {
              startAt: range.startAt ?? '2020-01-01T00:00:00Z',
              ...(range.endAt ? { endAt: range.endAt } : {})
            }
          }
        },
        sort: { sortField: 'CLOSED_AT', sortOrder: 'ASC' }
      },
      limit: 500,
      ...(cursor ? { cursor } : {})
    })
    // biome-ignore lint/suspicious/noExplicitAny: SDK union is awkward
    const orders: any[] = ((resp as any).orders as any[]) ?? []
    for (const o of orders) {
      const closedAt: string | undefined = o.closedAt ?? o.createdAt
      if (!closedAt) continue
      out.push({
        closedAt,
        netCents:
          cents(o.totalMoney) -
          cents(o.totalTaxMoney) -
          cents(o.totalTipMoney) -
          cents(o.totalServiceChargeMoney)
      })
    }
    cursor = (resp as { cursor?: string }).cursor
  } while (cursor)
  return out
}

/** Mobile sales on a con's America/Chicago dates (inclusive). */
export async function mobileSalesForDates(
  startDate: string,
  endDate: string
): Promise<{ orderCount: number; salesCents: number }> {
  // Query a padded UTC window, then keep exactly the Chicago calendar days.
  const sales = await fetchMobileSales({
    startAt: `${addDays(startDate, -1)}T00:00:00Z`,
    endAt: `${addDays(endDate, 2)}T00:00:00Z`
  })
  const mine = sales.filter((s) => {
    const d = dateInZone(s.closedAt)
    return d >= startDate && d <= endDate
  })
  return { orderCount: mine.length, salesCents: mine.reduce((s, x) => s + x.netCents, 0) }
}
