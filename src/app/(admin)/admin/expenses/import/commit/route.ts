import { requireAdmin } from '@/lib/auth/require-admin'
import { ImportCommitSchema, commitImport, getAccount } from '@/lib/db/queries/expenses'
import type { CommitResponse } from '@/lib/expenses/import-types'
import { revalidatePath } from 'next/cache'
import { NextResponse } from 'next/server'

// Route handlers are NOT covered by the (admin) layout gate — check here.
export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const MAX_BODY = 4 * 1024 * 1024

function reply(body: CommitResponse, status = 200) {
  return NextResponse.json(body, { status })
}

/** Save the reviewed preview (JSON) in one transaction. Duplicates are skipped. */
export async function POST(req: Request) {
  const admin = await requireAdmin()
  if (!admin) return reply({ error: 'Not authorized.' }, 403)
  if (Number(req.headers.get('content-length') ?? '0') > MAX_BODY) {
    return reply({ error: 'Too much data in one import.' }, 413)
  }
  let raw: unknown
  try {
    raw = await req.json()
  } catch {
    return reply({ error: 'Expected JSON.' }, 400)
  }
  const parsed = ImportCommitSchema.safeParse(raw)
  if (!parsed.success) {
    return reply({ error: parsed.error.issues[0]?.message ?? 'Invalid import.' }, 400)
  }
  if (!(await getAccount(parsed.data.accountId))) {
    return reply({ error: 'Account not found.' }, 400)
  }
  try {
    const r = await commitImport(parsed.data, admin.userId)
    revalidatePath('/admin/expenses')
    revalidatePath('/admin/cons', 'layout')
    return reply({
      imported: r.imported,
      duplicates: r.duplicates,
      expensesCreated: r.expensesCreated,
      rulesCreated: r.rulesCreated
    })
  } catch (err) {
    const msg = err instanceof Error ? err.message : ''
    return reply(
      {
        error: /foreign key/i.test(msg)
          ? 'A category or con no longer exists — reload and try again.'
          : 'Could not save the import.'
      },
      500
    )
  }
}
