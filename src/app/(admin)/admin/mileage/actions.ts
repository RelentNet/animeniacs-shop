'use server'

import type { ActionState } from '@/app/(admin)/admin/_components/ui-classes'
import { requireAdmin } from '@/lib/auth/require-admin'
import { setVehicleMethod } from '@/lib/db/queries/cons'
import {
  RateInputSchema,
  TripInputSchema,
  createTrip,
  deleteMileageRate,
  deleteTrip,
  listMileageRates,
  upsertMileageRate
} from '@/lib/db/queries/mileage'
import { formatTenths, rateForYear, toTenths, tripMilesTenths } from '@/lib/expenses/mileage'
import { revalidatePath } from 'next/cache'

const NOT_AUTHORIZED: ActionState = { error: 'Not authorized.' }

function str(form: FormData, key: string): string {
  const v = form.get(key)
  return typeof v === 'string' ? v.trim() : ''
}

function revalidate(): void {
  revalidatePath('/admin/mileage')
  revalidatePath('/admin/cons', 'layout')
  revalidatePath('/admin/expenses/reports')
}

/** Log a trip. Miles come from odometer start/end when given, else typed miles. */
export async function createTripAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const admin = await requireAdmin()
  if (!admin) return NOT_AUTHORIZED
  const roundTrip = form.get('roundTrip') === 'on'
  const odoStart = str(form, 'odometerStart')
  const odoEnd = str(form, 'odometerEnd')
  const miles = tripMilesTenths({
    miles: str(form, 'miles'),
    odometerStart: odoStart || null,
    odometerEnd: odoEnd || null,
    roundTrip
  })
  if (miles.error !== undefined) return { error: miles.error }
  const odo = (s: string) => {
    const t = toTenths(s)
    return t === null ? null : formatTenths(t)
  }
  const parsed = TripInputSchema.safeParse({
    tripOn: str(form, 'tripOn'),
    fromPlace: str(form, 'fromPlace'),
    toPlace: str(form, 'toPlace'),
    purpose: str(form, 'purpose'),
    milesTenths: miles.tenths,
    odometerStart: odoStart ? odo(odoStart) : null,
    odometerEnd: odoEnd ? odo(odoEnd) : null,
    roundTrip,
    vehicle: str(form, 'vehicle') || null,
    conId: str(form, 'conId') || null
  })
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Check the trip.' }
  try {
    await createTrip(parsed.data, admin.userId)
    revalidate()
    const year = Number(parsed.data.tripOn.slice(0, 4))
    const hasRate = rateForYear(await listMileageRates(), year) !== null
    return {
      ok: `Logged ${formatTenths(miles.tenths)} mi.${hasRate ? '' : ` No IRS rate for ${year} yet — add it below so the trip has a value.`}`
    }
  } catch (err) {
    return { error: err instanceof Error ? err.message : 'Could not save the trip.' }
  }
}

export async function deleteTripAction(id: string): Promise<void> {
  if (!(await requireAdmin())) return
  await deleteTrip(id)
  revalidate()
}

export async function saveRateAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  if (!(await requireAdmin())) return NOT_AUTHORIZED
  const parsed = RateInputSchema.safeParse({
    year: Number(str(form, 'year')),
    centsPerMile: str(form, 'centsPerMile')
  })
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Check the rate.' }
  await upsertMileageRate(parsed.data)
  revalidate()
  return { ok: `${parsed.data.year}: ${parsed.data.centsPerMile}¢ per mile saved.` }
}

export async function deleteRateAction(year: number): Promise<void> {
  if (!(await requireAdmin())) return
  await deleteMileageRate(year)
  revalidate()
}

export async function saveVehicleMethodAction(
  _prev: ActionState,
  form: FormData
): Promise<ActionState> {
  const admin = await requireAdmin()
  if (!admin) return NOT_AUTHORIZED
  const method = str(form, 'method')
  if (method !== 'mileage' && method !== 'actual') return { error: 'Pick a method.' }
  await setVehicleMethod(method, admin.userId)
  revalidate()
  return { ok: method === 'mileage' ? 'Using the IRS mileage rate.' : 'Using actual gas.' }
}
