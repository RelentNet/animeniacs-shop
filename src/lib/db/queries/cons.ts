import 'server-only'
import { db } from '@/lib/db/client'
import {
  type Con,
  cons,
  expenseAccounts,
  expenseCategories,
  expenseReceipts,
  expenses,
  mileageRates,
  mileageTrips,
  siteSettings
} from '@/lib/db/schema'
import {
  type ConCostResult,
  DEFAULT_CON_COST_CENTS,
  type VehicleMethod,
  conCost
} from '@/lib/expenses/con-cost'
import { mileageValueCents, rateForYear, toTenths } from '@/lib/expenses/mileage'
import { and, asc, desc, eq, gte, inArray, isNotNull, lte, ne, sql } from 'drizzle-orm'
import { z } from 'zod'

// ---------------------------------------------------------------------------
// Input schemas
// ---------------------------------------------------------------------------

export const IsoDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a YYYY-MM-DD date.')
  .refine((s) => !Number.isNaN(Date.parse(`${s}T00:00:00Z`)), 'Invalid date.')

export const ConInputSchema = z
  .object({
    name: z.string().trim().min(1, 'Name is required.').max(200),
    startDate: IsoDateSchema,
    endDate: IsoDateSchema,
    city: z.string().trim().max(200).nullable(),
    costOverrideCents: z.number().int().min(0).max(100_000_000).nullable(),
    costsFinal: z.boolean(),
    notes: z.string().trim().max(5000).nullable()
  })
  .refine((c) => c.endDate >= c.startDate, {
    message: 'End date must be on or after the start date.',
    path: ['endDate']
  })

export type ConInput = z.infer<typeof ConInputSchema>

export const ConCostSettingsSchema = z.object({
  defaultCents: z.number().int().min(0).max(100_000_000),
  vehicleMethod: z.enum(['mileage', 'actual'])
})

export type ConCostSettings = z.infer<typeof ConCostSettingsSchema>

export const SETTING_DEFAULT_CON_COST = 'cons.defaultCostCents'
export const SETTING_VEHICLE_METHOD = 'vehicle.method'

export class ConOverlapError extends Error {
  constructor(readonly conflict: Pick<Con, 'id' | 'name' | 'startDate' | 'endDate'>) {
    super(
      `Dates overlap "${conflict.name}" (${conflict.startDate} – ${conflict.endDate}). Only one con can run at a time.`
    )
    this.name = 'ConOverlapError'
  }
}

// ---------------------------------------------------------------------------
// Settings (site_settings; uncached — admin pages must see saves immediately)
// ---------------------------------------------------------------------------

export async function getConCostSettings(): Promise<ConCostSettings> {
  const rows = await db
    .select({ key: siteSettings.key, value: siteSettings.value })
    .from(siteSettings)
    .where(inArray(siteSettings.key, [SETTING_DEFAULT_CON_COST, SETTING_VEHICLE_METHOD]))
  const byKey = new Map(rows.map((r) => [r.key, r.value]))
  const d = byKey.get(SETTING_DEFAULT_CON_COST)
  const v = byKey.get(SETTING_VEHICLE_METHOD)
  return {
    defaultCents:
      typeof d === 'number' && Number.isSafeInteger(d) && d >= 0 ? d : DEFAULT_CON_COST_CENTS,
    vehicleMethod: v === 'actual' ? 'actual' : 'mileage'
  }
}

async function putSetting(key: string, value: unknown, updatedBy: string | null): Promise<void> {
  await db
    .insert(siteSettings)
    .values({ key, value, updatedBy })
    .onConflictDoUpdate({
      target: siteSettings.key,
      set: { value, updatedBy, updatedAt: new Date() }
    })
}

export async function setDefaultConCost(cents: number, updatedBy: string | null): Promise<void> {
  const { defaultCents } = ConCostSettingsSchema.pick({ defaultCents: true }).parse({
    defaultCents: cents
  })
  await putSetting(SETTING_DEFAULT_CON_COST, defaultCents, updatedBy)
}

export async function setVehicleMethod(
  method: VehicleMethod,
  updatedBy: string | null
): Promise<void> {
  const { vehicleMethod } = ConCostSettingsSchema.pick({ vehicleMethod: true }).parse({
    vehicleMethod: method
  })
  await putSetting(SETTING_VEHICLE_METHOD, vehicleMethod, updatedBy)
}

// ---------------------------------------------------------------------------
// Cons CRUD
// ---------------------------------------------------------------------------

export async function listCons(): Promise<Con[]> {
  return db.select().from(cons).orderBy(desc(cons.startDate))
}

export async function getCon(id: string): Promise<Con | null> {
  if (!z.string().uuid().safeParse(id).success) return null
  const rows = await db.select().from(cons).where(eq(cons.id, id)).limit(1)
  return rows[0] ?? null
}

/** The first con sharing at least one day with the range (excluding `excludeId`). */
export async function findOverlappingCon(
  range: { startDate: string; endDate: string },
  excludeId?: string
): Promise<Con | null> {
  const conds = [lte(cons.startDate, range.endDate), gte(cons.endDate, range.startDate)]
  if (excludeId) conds.push(ne(cons.id, excludeId))
  const rows = await db
    .select()
    .from(cons)
    .where(and(...conds))
    .orderBy(asc(cons.startDate))
    .limit(1)
  return rows[0] ?? null
}

/** Create a con. Throws ConOverlapError if another con shares a day. */
export async function createCon(input: ConInput): Promise<Con> {
  const v = ConInputSchema.parse(input)
  const clash = await findOverlappingCon(v)
  if (clash) throw new ConOverlapError(clash)
  const [row] = await db.insert(cons).values(v).returning()
  if (!row) throw new Error('Insert returned no row.')
  return row
}

export async function updateCon(id: string, input: ConInput): Promise<Con> {
  z.string().uuid().parse(id)
  const v = ConInputSchema.parse(input)
  const clash = await findOverlappingCon(v, id)
  if (clash) throw new ConOverlapError(clash)
  const [row] = await db
    .update(cons)
    .set({ ...v, updatedAt: new Date() })
    .where(eq(cons.id, id))
    .returning()
  if (!row) throw new Error('Con not found.')
  return row
}

/** Delete a con. Its expenses and trips stay (their con_id is set to null). */
export async function deleteCon(id: string): Promise<void> {
  z.string().uuid().parse(id)
  await db.delete(cons).where(eq(cons.id, id))
}

// ---------------------------------------------------------------------------
// Con cost
// ---------------------------------------------------------------------------

type Rate = { year: number; centsPerMile: string }

async function listMileageRatesRaw(): Promise<Rate[]> {
  return db.select().from(mileageRates).orderBy(desc(mileageRates.year))
}

/** Value of each trip at its year's IRS rate (null when that year has no rate). */
function tripValue(t: { tripOn: string; miles: string }, rates: Rate[]) {
  const tenths = toTenths(t.miles) ?? 0
  const valueCents = mileageValueCents(tenths, rateForYear(rates, Number(t.tripOn.slice(0, 4))))
  return { tenths, valueCents }
}

export interface ConWithCost {
  con: Con
  cost: ConCostResult
  expenseCount: number
  tripCount: number
  tripsMissingRate: number
}

/** Every con with its computed cost (list page). Two grouped queries + trips. */
export async function listConsWithCost(): Promise<ConWithCost[]> {
  const [all, settings, rates, expenseAggs, trips] = await Promise.all([
    listCons(),
    getConCostSettings(),
    listMileageRatesRaw(),
    db
      .select({
        conId: expenses.conId,
        countsConCost: expenseCategories.countsConCost,
        isFuel: expenseCategories.isFuel,
        amountCents: sql<number>`coalesce(sum(${expenses.amountCents}), 0)::int`,
        count: sql<number>`count(*)::int`
      })
      .from(expenses)
      .innerJoin(expenseCategories, eq(expenses.categoryId, expenseCategories.id))
      .where(isNotNull(expenses.conId))
      .groupBy(expenses.conId, expenseCategories.countsConCost, expenseCategories.isFuel),
    db
      .select({ conId: mileageTrips.conId, tripOn: mileageTrips.tripOn, miles: mileageTrips.miles })
      .from(mileageTrips)
      .where(isNotNull(mileageTrips.conId))
  ])

  return all.map((con) => {
    const mine = expenseAggs.filter((a) => a.conId === con.id)
    const myTrips = trips.filter((t) => t.conId === con.id).map((t) => tripValue(t, rates))
    const cost = conCost({
      overrideCents: con.costOverrideCents,
      costsFinal: con.costsFinal,
      defaultCents: settings.defaultCents,
      vehicleMethod: settings.vehicleMethod,
      expenses: mine.map((a) => ({
        amountCents: Number(a.amountCents),
        countsConCost: a.countsConCost,
        isFuel: a.isFuel
      })),
      mileageCents: myTrips.reduce((s, t) => s + (t.valueCents ?? 0), 0)
    })
    return {
      con,
      cost,
      expenseCount: mine.reduce((s, a) => s + Number(a.count), 0),
      tripCount: myTrips.length,
      tripsMissingRate: myTrips.filter((t) => t.valueCents === null).length
    }
  })
}

export interface ConSheetExpense {
  id: string
  spentOn: string
  amountCents: number
  vendor: string
  categoryName: string
  countsConCost: boolean
  isFuel: boolean
  accountName: string | null
  note: string | null
  receiptIds: string[]
}

export interface ConSheetTrip {
  id: string
  tripOn: string
  fromPlace: string
  toPlace: string
  purpose: string
  tenths: number
  valueCents: number | null
}

export interface ConSheet {
  con: Con
  settings: ConCostSettings
  expenses: ConSheetExpense[]
  trips: ConSheetTrip[]
  cost: ConCostResult
}

export async function getConSheet(id: string): Promise<ConSheet | null> {
  const con = await getCon(id)
  if (!con) return null
  const [settings, rates, expRows, tripRows] = await Promise.all([
    getConCostSettings(),
    listMileageRatesRaw(),
    db
      .select({
        id: expenses.id,
        spentOn: expenses.spentOn,
        amountCents: expenses.amountCents,
        vendor: expenses.vendor,
        categoryName: expenseCategories.name,
        countsConCost: expenseCategories.countsConCost,
        isFuel: expenseCategories.isFuel,
        accountName: expenseAccounts.name,
        note: expenses.note
      })
      .from(expenses)
      .innerJoin(expenseCategories, eq(expenses.categoryId, expenseCategories.id))
      .leftJoin(expenseAccounts, eq(expenses.accountId, expenseAccounts.id))
      .where(eq(expenses.conId, id))
      .orderBy(asc(expenses.spentOn), asc(expenseCategories.sort)),
    db
      .select()
      .from(mileageTrips)
      .where(eq(mileageTrips.conId, id))
      .orderBy(asc(mileageTrips.tripOn))
  ])
  const receipts =
    expRows.length === 0
      ? []
      : await db
          .select({ id: expenseReceipts.id, expenseId: expenseReceipts.expenseId })
          .from(expenseReceipts)
          .where(
            inArray(
              expenseReceipts.expenseId,
              expRows.map((e) => e.id)
            )
          )
  const trips = tripRows.map((t) => ({
    id: t.id,
    tripOn: t.tripOn,
    fromPlace: t.fromPlace,
    toPlace: t.toPlace,
    purpose: t.purpose,
    ...tripValue(t, rates)
  }))
  const cost = conCost({
    overrideCents: con.costOverrideCents,
    costsFinal: con.costsFinal,
    defaultCents: settings.defaultCents,
    vehicleMethod: settings.vehicleMethod,
    expenses: expRows,
    mileageCents: trips.reduce((s, t) => s + (t.valueCents ?? 0), 0)
  })
  return {
    con,
    settings,
    cost,
    trips,
    expenses: expRows.map((e) => ({
      ...e,
      receiptIds: receipts.filter((r) => r.expenseId === e.id).map((r) => r.id)
    }))
  }
}
