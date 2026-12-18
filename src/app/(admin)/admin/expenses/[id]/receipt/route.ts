import { requireAdmin } from '@/lib/auth/require-admin'
import { addReceipt, getExpense } from '@/lib/db/queries/expenses'
import { MAX_IMAGE_INPUT_BYTES, ReceiptError, processReceipt } from '@/lib/expenses/receipt'
import { revalidatePath } from 'next/cache'
import { NextResponse } from 'next/server'

// Route handlers are NOT covered by the (admin) layout gate — check here.
export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

/** POST multipart `file` → private receipt (WebP ≤1600px or PDF ≤5 MB) in Postgres. */
export async function POST(req: Request, { params }: { params: { id: string } }) {
  if (!(await requireAdmin())) {
    return NextResponse.json({ error: 'Not authorized.' }, { status: 403 })
  }
  const declared = Number(req.headers.get('content-length') ?? '0')
  if (declared > MAX_IMAGE_INPUT_BYTES + 64 * 1024) {
    return NextResponse.json({ error: 'Receipt is larger than 15 MB.' }, { status: 413 })
  }
  const expense = await getExpense(params.id)
  if (!expense) return NextResponse.json({ error: 'Expense not found.' }, { status: 404 })

  let file: FormDataEntryValue | null
  try {
    file = (await req.formData()).get('file')
  } catch {
    return NextResponse.json({ error: 'Expected a file upload.' }, { status: 400 })
  }
  if (!(file instanceof File)) {
    return NextResponse.json({ error: 'Expected a file upload.' }, { status: 400 })
  }
  try {
    const processed = await processReceipt(file)
    const id = await addReceipt({ expenseId: expense.id, ...processed })
    revalidatePath(`/admin/expenses/${expense.id}`)
    revalidatePath('/admin/expenses')
    return NextResponse.json({ id })
  } catch (err) {
    const message = err instanceof ReceiptError ? err.message : 'Could not save the receipt.'
    return NextResponse.json(
      { error: message },
      { status: err instanceof ReceiptError ? 400 : 500 }
    )
  }
}
