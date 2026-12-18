/**
 * PURE con date helpers (spec §3.2 / §4.1). Dates are calendar 'YYYY-MM-DD'
 * strings; sales are bucketed by America/Chicago calendar day.
 */

export interface ConRange {
  id: string
  startDate: string
  endDate: string
}

export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number]
  const dt = new Date(Date.UTC(y, m - 1, d + days))
  return dt.toISOString().slice(0, 10)
}

export function daysBetween(a: string, b: string): number {
  const toUtc = (s: string) => {
    const [y, m, d] = s.split('-').map(Number) as [number, number, number]
    return Date.UTC(y, m - 1, d)
  }
  return Math.round((toUtc(b) - toUtc(a)) / 86_400_000)
}

/** Inclusive date ranges share at least one day. */
export function rangesOverlap(
  a: { startDate: string; endDate: string },
  b: { startDate: string; endDate: string }
): boolean {
  return a.startDate <= b.endDate && b.startDate <= a.endDate
}

/**
 * The con a dated expense most likely belongs to: the date falls between 2 days
 * before the con starts and 1 day after it ends (travel days). A con whose REAL
 * dates contain the day wins; otherwise the one the day is fewest days outside.
 * Null if none.
 */
export function suggestCon(date: string, cons: ConRange[]): string | null {
  const hits = cons.filter((c) => date >= addDays(c.startDate, -2) && date <= addDays(c.endDate, 1))
  if (hits.length === 0) return null
  const inside = hits.find((c) => date >= c.startDate && date <= c.endDate)
  if (inside) return inside.id
  // Days outside the con's real dates (before start or after end); fewest wins.
  const distance = (c: ConRange) =>
    date < c.startDate ? daysBetween(date, c.startDate) : daysBetween(c.endDate, date)
  hits.sort((a, b) => distance(a) - distance(b))
  return hits[0]?.id ?? null
}

/** Calendar day of an instant in a time zone ('YYYY-MM-DD'). */
export function dateInZone(iso: string, timeZone = 'America/Chicago'): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date(iso))
}

export interface SaleInstant {
  closedAt: string // ISO instant
  netCents: number
}

export interface ConProposal {
  startDate: string
  endDate: string
  orderCount: number
  salesCents: number
  saleDays: number
}

/**
 * "Find cons from sales": group Mobile-location sale days (America/Chicago) into
 * proposed cons. A gap of MORE than `gapDays` (2) between sale days starts a new
 * con; only groups with at least `minOrders` (10) orders are kept. Oldest first.
 */
export function clusterConsFromSales(
  sales: SaleInstant[],
  opts: { timeZone?: string; gapDays?: number; minOrders?: number } = {}
): ConProposal[] {
  const tz = opts.timeZone ?? 'America/Chicago'
  const gap = opts.gapDays ?? 2
  const min = opts.minOrders ?? 10
  const byDay = new Map<string, { orders: number; cents: number }>()
  for (const s of sales) {
    const day = dateInZone(s.closedAt, tz)
    const agg = byDay.get(day) ?? { orders: 0, cents: 0 }
    agg.orders += 1
    agg.cents += s.netCents
    byDay.set(day, agg)
  }
  const days = [...byDay.keys()].sort()
  const out: ConProposal[] = []
  let cur: ConProposal | null = null
  let prev: string | null = null
  for (const day of days) {
    const agg = byDay.get(day) ?? { orders: 0, cents: 0 }
    if (!cur || (prev && daysBetween(prev, day) > gap)) {
      if (cur) out.push(cur)
      cur = { startDate: day, endDate: day, orderCount: 0, salesCents: 0, saleDays: 0 }
    }
    cur.endDate = day
    cur.orderCount += agg.orders
    cur.salesCents += agg.cents
    cur.saleDays += 1
    prev = day
  }
  if (cur) out.push(cur)
  return out.filter((c) => c.orderCount >= min)
}
