'use server'

import type { ActionState } from '@/app/(admin)/admin/_components/ui-classes'
import { requireAdmin } from '@/lib/auth/require-admin'
import {
  AccountInputSchema,
  CategoryInputSchema,
  DecideInputSchema,
  type ExpenseInput,
  ExpenseInputSchema,
  RuleInputSchema,
  createAccount,
  createCategory,
  createExpense,
  createRule,
  decideTransaction,
  deleteExpense,
  deleteReceipt,
  deleteRule,
  setAccountActive,
  updateCategory,
  updateExpense
} from '@/lib/db/queries/expenses'
import { parseMoneyToCents } from '@/lib/expenses/money'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'

/*
 * Every action re-checks admin itself (defense in depth on top of the (admin)
 * layout gate), validates with the query layer's Zod schemas, and returns a
 * message instead of throwing so the form can show it.
 */

const NOT_AUTHORIZED: ActionState = { error: 'Not authorized.' }

function str(form: FormData, key: string): string {
  const v = form.get(key)
  return typeof v === 'string' ? v.trim() : ''
}

function nullable(form: FormData, key: string): string | null {
  return str(form, key) || null
}

function firstIssue(err: unknown): string {
  if (err && typeof err === 'object' && 'issues' in err) {
    const issues = (err as { issues: Array<{ message: string }> }).issues
    if (issues[0]) return issues[0].message
  }
  return err instanceof Error ? err.message : 'Something went wrong.'
}

function expenseFromForm(form: FormData): { input?: ExpenseInput; error?: string } {
  const cents = parseMoneyToCents(str(form, 'amount'))
  if (cents === null || cents <= 0) return { error: 'Enter a positive dollar amount.' }
  const parsed = ExpenseInputSchema.safeParse({
    spentOn: str(form, 'spentOn'),
    amountCents: cents,
    vendor: str(form, 'vendor'),
    categoryId: str(form, 'categoryId'),
    conId: nullable(form, 'conId'),
    accountId: nullable(form, 'accountId'),
    note: nullable(form, 'note')
  })
  if (!parsed.success) return { error: firstIssue(parsed.error) }
  return { input: parsed.data }
}

function revalidateExpenses(): void {
  revalidatePath('/admin/expenses')
  revalidatePath('/admin/cons', 'layout')
}

/** Create a manual expense. Returns its id so the client can upload a receipt. */
export async function createExpenseAction(
  form: FormData
): Promise<ActionState & { expenseId?: string }> {
  const admin = await requireAdmin()
  if (!admin) return NOT_AUTHORIZED
  const { input, error } = expenseFromForm(form)
  if (!input) return { error }
  try {
    const expenseId = await createExpense(input, admin.userId)
    revalidateExpenses()
    return { ok: `Saved ${input.vendor}.`, expenseId }
  } catch (err) {
    return { error: firstIssue(err) }
  }
}

export async function updateExpenseAction(
  id: string,
  _prev: ActionState,
  form: FormData
): Promise<ActionState> {
  const admin = await requireAdmin()
  if (!admin) return NOT_AUTHORIZED
  const { input, error } = expenseFromForm(form)
  if (!input) return { error }
  try {
    await updateExpense(id, input)
    revalidateExpenses()
    revalidatePath(`/admin/expenses/${id}`)
    return { ok: 'Saved.' }
  } catch (err) {
    return { error: firstIssue(err) }
  }
}

export async function deleteExpenseAction(id: string): Promise<void> {
  if (!(await requireAdmin())) return
  await deleteExpense(id)
  revalidateExpenses()
  redirect('/admin/expenses')
}

export async function deleteReceiptAction(expenseId: string, receiptId: string): Promise<void> {
  if (!(await requireAdmin())) return
  await deleteReceipt(receiptId)
  revalidatePath(`/admin/expenses/${expenseId}`)
  revalidateExpenses()
}

/** Resolve an unreviewed statement row (Expense with a category, or Ignore). */
export async function decideTransactionAction(
  _prev: ActionState,
  form: FormData
): Promise<ActionState> {
  const admin = await requireAdmin()
  if (!admin) return NOT_AUTHORIZED
  const action = str(form, 'decision')
  const parsed = DecideInputSchema.safeParse(
    action === 'ignore'
      ? { action: 'ignore' }
      : {
          action: 'expense',
          categoryId: str(form, 'categoryId'),
          conId: nullable(form, 'conId'),
          vendor: nullable(form, 'vendor')
        }
  )
  if (!parsed.success) return { error: 'Pick a category to save it as an expense.' }
  try {
    await decideTransaction(str(form, 'transactionId'), parsed.data, admin.userId)
    revalidateExpenses()
    return { ok: action === 'ignore' ? 'Ignored.' : 'Saved as an expense.' }
  } catch (err) {
    return { error: firstIssue(err) }
  }
}

function categoryFromForm(form: FormData) {
  return CategoryInputSchema.safeParse({
    name: str(form, 'name'),
    countsConCost: form.get('countsConCost') === 'on',
    isMaterials: form.get('isMaterials') === 'on',
    isFuel: form.get('isFuel') === 'on',
    sort: Number(str(form, 'sort') || '0'),
    active: form.get('active') === 'on'
  })
}

export async function saveCategoryAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  if (!(await requireAdmin())) return NOT_AUTHORIZED
  const parsed = categoryFromForm(form)
  if (!parsed.success) return { error: firstIssue(parsed.error) }
  const id = str(form, 'id')
  try {
    if (id) await updateCategory(id, parsed.data)
    else await createCategory(parsed.data)
    revalidateExpenses()
    return { ok: `Saved ${parsed.data.name}.` }
  } catch (err) {
    const msg = firstIssue(err)
    return { error: /unique|duplicate/i.test(msg) ? 'A category with that name exists.' : msg }
  }
}

export async function createAccountAction(
  _prev: ActionState,
  form: FormData
): Promise<ActionState> {
  if (!(await requireAdmin())) return NOT_AUTHORIZED
  const parsed = AccountInputSchema.safeParse({
    name: str(form, 'name'),
    kind: str(form, 'kind'),
    last4: nullable(form, 'last4')
  })
  if (!parsed.success) return { error: firstIssue(parsed.error) }
  try {
    await createAccount(parsed.data)
    revalidatePath('/admin/expenses/import')
    revalidateExpenses()
    return { ok: `Added ${parsed.data.name}.` }
  } catch (err) {
    return { error: firstIssue(err) }
  }
}

export async function setAccountActiveAction(id: string, active: boolean): Promise<void> {
  if (!(await requireAdmin())) return
  await setAccountActive(id, active)
  revalidatePath('/admin/expenses/import')
  revalidateExpenses()
}

export async function createRuleAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  if (!(await requireAdmin())) return NOT_AUTHORIZED
  const action = str(form, 'action') === 'ignore' ? 'ignore' : 'categorize'
  const parsed = RuleInputSchema.safeParse({
    matchText: str(form, 'matchText'),
    action,
    categoryId: action === 'ignore' ? null : nullable(form, 'categoryId')
  })
  if (!parsed.success) return { error: firstIssue(parsed.error) }
  try {
    await createRule(parsed.data)
    revalidatePath('/admin/expenses/rules')
    return { ok: `Rule saved for “${parsed.data.matchText}”.` }
  } catch (err) {
    return { error: firstIssue(err) }
  }
}

export async function deleteRuleAction(id: string): Promise<void> {
  if (!(await requireAdmin())) return
  await deleteRule(id)
  revalidatePath('/admin/expenses/rules')
}
