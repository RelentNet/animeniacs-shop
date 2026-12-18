import 'server-only'
import { db } from '@/lib/db/client'
import { type MileageRate, cons, mileageRates, mileageTrips } from '@/lib/db/schema'
import { formatTenths, mileageValueCents, rateForYear, toTenths } from '@/lib/expenses/mileage'
import { and, asc, desc, eq, gte, lte, sql } from 'drizzle-orm'
import { z } from 'zod'
import { IsoDateSchema } from './cons'

export const TripInputSchema = z.object({
  tripOn: IsoDateSchema,
  fromPlace: z.string().trim().min(1, 'Where did you start?').max(200),
  toPlace: z.string().trim().min(1, 'Where did you go?').max(200),
  purpose: z.string().trim().min(1, 'Purpose is required.').max(300),
  /** Total business miles in TENTHS (round trip already doubled). */
  milesTenths: z.number().int().positive().max(999_999),
  odometerStart: z
    .string()
    .regex(/^\d+(\.\d)?$/)
    .nullable(),
  odometerEnd: z
    .string()
    .regex(/^\d+(\.\d)?$/)
    .nullable(),
  roundTrip: z.boolean(),
  vehicle: z.string().trim().max(100).nullable(),
  conId: z.string().uuid().nullable()
})

export type TripInput = z.infer<typeof TripInputSchema>

export const RateInputSchema = z.object({
  year: z.number().int().min(2000).max(2100),
  centsPerMile: z
    .string()
    .trim()
    .regex(/^\d{1,4}(\.\d{1,2})?$/, 'Cents per mile, e.g. 70 or 72.5')
    .refine((s) => Number(s) > 0, 'Must be more than 0.')
})

export async function listMileageRates(): Promise<MileageRate[]> {
  return db.select().from(mileageRates).orderBy(desc(mileageRates.year))
}

export async function upsertMileageRate(input: z.infer<typeof RateInputSchema>): Promise<void> {
  const v = RateInputSchema.parse(input)
  await db
    .insert(mileageRates)
    .values({ year: v.year, centsPerMile: v.centsPerMile })
    .onConflictDoUpdate({ target: mileageRates.year, set: { centsPerMile: v.centsPerMile } })
}

export async function deleteMileageRate(year: number): Promise<void> {
  await db.delete(mileageRates).where(eq(mileageRates.year, z.number().int().parse(year)))
}

export async function createTrip(input: TripInput, createdBy: string | null): Promise<string> {
  const v = TripInputSchema.parse(input)
  const [row] = await db
    .insert(mileageTrips)
    .values({
      tripOn: v.tripOn,
      fromPlace: v.fromPlace,
      toPlace: v.toPlace,
      purpose: v.purpose,
      miles: formatTenths(v.milesTenths),
      odometerStart: v.odometerStart,
      odometerEnd: v.odometerEnd,
      roundTrip: v.roundTrip,
      vehicle: v.vehicle,
      conId: v.conId,
      createdBy
    })
    .returning({ id: mileageTrips.id })
  if (!row) throw new Error('Insert returned no row.')
  return row.id
}

export async function deleteTrip(id: string): Promise<void> {
  await db.delete(mileageTrips).where(eq(mileageTrips.id, z.string().uuid().parse(id)))
}

export interface TripRow {
  id: string
  tripOn: string
  fromPlace: string
  toPlace: string
  purpose: string
  tenths: number
  roundTrip: boolean
  odometerStart: string | null
  odometerEnd: string | null
  vehicle: string | null
  conId: string | null
  conName: string | null
  /** Null when the trip's year has no IRS rate yet. */
  valueCents: number | null
}

/** Trips in a calendar year (oldest first), valued at that year's IRS rate. */
export async function listTrips(year: number): Promise<TripRow[]> {
  const y = z.number().int().min(2000).max(2100).parse(year)
  const [rows, rates] = await Promise.all([
    db
      .select({
        id: mileageTrips.id,
        tripOn: mileageTrips.tripOn,
        fromPlace: mileageTrips.fromPlace,
        toPlace: mileageTrips.toPlace,
        purpose: mileageTrips.purpose,
        miles: mileageTrips.miles,
        roundTrip: mileageTrips.roundTrip,
        odometerStart: mileageTrips.odometerStart,
        odometerEnd: mileageTrips.odometerEnd,
        vehicle: mileageTrips.vehicle,
        conId: mileageTrips.conId,
        conName: cons.name
      })
      .from(mileageTrips)
      .leftJoin(cons, eq(mileageTrips.conId, cons.id))
      .where(and(gte(mileageTrips.tripOn, `${y}-01-01`), lte(mileageTrips.tripOn, `${y}-12-31`)))
      .orderBy(asc(mileageTrips.tripOn), asc(mileageTrips.createdAt)),
    listMileageRates()
  ])
  const rate = rateForYear(rates, y)
  return rows.map(({ miles, ...r }) => {
    const tenths = toTenths(miles) ?? 0
    return { ...r, tenths, valueCents: mileageValueCents(tenths, rate) }
  })
}

/** Years that have trips (newest first), for the year picker. */
export async function listTripYears(): Promise<number[]> {
  const rows = await db
    .select({ y: sql<number>`distinct extract(year from ${mileageTrips.tripOn})::int` })
    .from(mileageTrips)
  return rows.map((r) => Number(r.y)).sort((a, b) => b - a)
}
