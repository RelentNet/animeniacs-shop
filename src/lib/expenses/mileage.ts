/**
 * PURE mileage math (spec §3.5). Miles are carried as integer TENTHS of a mile
 * and the IRS rate as integer HUNDREDTHS of a cent per mile, so the value is
 * integer math with a single half-up rounding to the cent.
 */

/** "123.4" | 123.4 → 1234 tenths. Null for blank/invalid/negative. */
export function toTenths(raw: string | number | null | undefined): number | null {
  if (raw === null || raw === undefined) return null
  const s = String(raw).trim().replace(/,/g, '')
  if (!/^\d+(\.\d+)?$/.test(s)) return null
  const [i = '0', f = ''] = s.split('.')
  let tenths = Number(i) * 10 + Number((f[0] ?? '0') as string)
  if (Number(f[1] ?? '0') >= 5) tenths += 1
  return Number.isSafeInteger(tenths) ? tenths : null
}

export function formatTenths(tenths: number): string {
  return `${Math.floor(tenths / 10)}.${tenths % 10}`
}

export interface TripMilesInput {
  miles?: string | number | null
  odometerStart?: string | number | null
  odometerEnd?: string | number | null
  roundTrip: boolean
}

/**
 * Business miles for a trip, in tenths. Odometer start+end (when both given)
 * win over typed miles. A round trip doubles the one-way distance.
 */
export function tripMilesTenths(
  input: TripMilesInput
): { tenths: number; error?: undefined } | { tenths?: undefined; error: string } {
  const start = toTenths(input.odometerStart)
  const end = toTenths(input.odometerEnd)
  let oneWay: number | null
  if (start !== null || end !== null) {
    if (start === null || end === null) return { error: 'Enter both odometer readings.' }
    if (end <= start) return { error: 'Odometer end must be greater than start.' }
    oneWay = end - start
  } else {
    oneWay = toTenths(input.miles)
    if (oneWay === null || oneWay <= 0) return { error: 'Enter the miles or odometer readings.' }
  }
  const tenths = input.roundTrip ? oneWay * 2 : oneWay
  if (tenths > 999_999) return { error: 'That is too many miles for one trip.' }
  return { tenths }
}

/** "72.50" cents/mile → 7250 hundredths of a cent. Null if blank/invalid. */
export function rateToHundredths(rate: string | number | null | undefined): number | null {
  if (rate === null || rate === undefined) return null
  const s = String(rate).trim()
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null
  const [i = '0', f = ''] = s.split('.')
  return Number(i) * 100 + Number(f.padEnd(2, '0'))
}

/**
 * Value of a trip in cents = miles × the IRS rate for the trip's year. Null when
 * that year has no rate yet (the UI warns; we never guess a rate).
 */
export function mileageValueCents(
  tenths: number,
  centsPerMile: string | number | null | undefined
): number | null {
  const rate = rateToHundredths(centsPerMile)
  if (rate === null) return null
  // tenths-of-mile × hundredths-of-cent = thousandths of a cent.
  return Math.floor((tenths * rate + 500) / 1000)
}

export function rateForYear(
  rates: Array<{ year: number; centsPerMile: string }>,
  year: number
): string | null {
  return rates.find((r) => r.year === year)?.centsPerMile ?? null
}
