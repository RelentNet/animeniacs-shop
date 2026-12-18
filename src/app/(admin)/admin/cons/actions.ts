'use server'

import type { ActionState } from '@/app/(admin)/admin/_components/ui-classes'
import { requireAdmin } from '@/lib/auth/require-admin'
import {
  type ConInput,
  ConInputSchema,
  ConOverlapError,
  createCon,
  deleteCon,
  listCons,
  setDefaultConCost,
  updateCon
} from '@/lib/db/queries/cons'
import { type ConProposal, clusterConsFromSales, rangesOverlap } from '@/lib/expenses/cons'
import { parseMoneyToCents } from '@/lib/expenses/money'
import { fetchMobileSales } from '@/lib/square/mobile-sales'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'

const NOT_AUTHORIZED: ActionState = { error: 'Not authorized.' }

function str(form: FormData, key: string): string {
  const v = form.get(key)
  return typeof v === 'string' ? v.trim() : ''
}

function conFromForm(form: FormData): { input?: ConInput; error?: string } {
  const overrideRaw = str(form, 'costOverride')
  let costOverrideCents: number | null = null
  if (overrideRaw) {
    const c = parseMoneyToCents(overrideRaw)
    if (c === null || c < 0) return { error: 'Cost override must be a dollar amount (or blank).' }
    costOverrideCents = c
  }
  const parsed = ConInputSchema.safeParse({
    name: str(form, 'name'),
    startDate: str(form, 'startDate'),
    endDate: str(form, 'endDate') || str(form, 'startDate'),
    city: str(form, 'city') || null,
    costOverrideCents,
    costsFinal: form.get('costsFinal') === 'on',
    notes: str(form, 'notes') || null
  })
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Check the con.' }
  return { input: parsed.data }
}

function revalidate(id?: string): void {
  revalidatePath('/admin/cons')
  if (id) revalidatePath(`/admin/cons/${id}`)
  revalidatePath('/admin/expenses')
  revalidatePath('/admin/mileage')
}

export async function createConAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  if (!(await requireAdmin())) return NOT_AUTHORIZED
  const { input, error } = conFromForm(form)
  if (!input) return { error }
  try {
    const con = await createCon(input)
    revalidate(con.id)
    return { ok: `Added ${con.name}.` }
  } catch (err) {
    if (err instanceof ConOverlapError) return { error: err.message }
    return { error: err instanceof Error ? err.message : 'Could not save.' }
  }
}

export async function updateConAction(
  id: string,
  _prev: ActionState,
  form: FormData
): Promise<ActionState> {
  if (!(await requireAdmin())) return NOT_AUTHORIZED
  const { input, error } = conFromForm(form)
  if (!input) return { error }
  try {
    await updateCon(id, input)
    revalidate(id)
    return { ok: 'Saved.' }
  } catch (err) {
    if (err instanceof ConOverlapError) return { error: err.message }
    return { error: err instanceof Error ? err.message : 'Could not save.' }
  }
}

export async function deleteConAction(id: string): Promise<void> {
  if (!(await requireAdmin())) return
  await deleteCon(id)
  revalidate()
  redirect('/admin/cons')
}

export async function saveDefaultCostAction(
  _prev: ActionState,
  form: FormData
): Promise<ActionState> {
  const admin = await requireAdmin()
  if (!admin) return NOT_AUTHORIZED
  const cents = parseMoneyToCents(str(form, 'defaultCost'))
  if (cents === null || cents < 0) return { error: 'Enter a dollar amount.' }
  await setDefaultConCost(cents, admin.userId)
  revalidate()
  return { ok: 'Default con cost saved.' }
}

export interface FindConsState {
  error?: string
  proposals?: Array<ConProposal & { overlapsName: string | null }>
  scanned?: number
}

/**
 * "Find cons from sales": read Mobile-location sales from Square (read-only) and
 * propose cons — America/Chicago days, a gap of more than 2 days splits, groups
 * under 10 orders dropped. Proposals that overlap an existing con are marked.
 */
export async function findConsFromSalesAction(_prev: FindConsState): Promise<FindConsState> {
  if (!(await requireAdmin())) return { error: 'Not authorized.' }
  try {
    const [sales, existing] = await Promise.all([fetchMobileSales({}), listCons()])
    const proposals = clusterConsFromSales(sales).map((p) => ({
      ...p,
      overlapsName: existing.find((c) => rangesOverlap(c, p))?.name ?? null
    }))
    return { proposals: proposals.reverse(), scanned: sales.length }
  } catch (err) {
    return { error: err instanceof Error ? err.message : 'Could not read sales from Square.' }
  }
}
