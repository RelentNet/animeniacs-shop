import { ConfirmButton } from '@/app/(admin)/admin/_components/ui'
import { listCons } from '@/lib/db/queries/cons'
import { getExpense, listAccounts, listCategories } from '@/lib/db/queries/expenses'
import { centsToDecimal } from '@/lib/expenses/money'
import type { Route } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ExpenseForm } from '../_components/ExpenseForm'
import { ReceiptUpload } from '../_components/ReceiptUpload'
import { deleteExpenseAction, deleteReceiptAction, updateExpenseAction } from '../actions'

export const dynamic = 'force-dynamic'

export const metadata = { title: 'Expense — Animeniacs admin' }

export default async function ExpenseDetailPage({ params }: { params: { id: string } }) {
  const expense = await getExpense(params.id)
  if (!expense) notFound()
  const [categories, cons, accounts] = await Promise.all([
    listCategories(true),
    listCons(),
    listAccounts(true)
  ])

  return (
    <div className="space-y-8">
      <div>
        <p className="eyebrow">
          <Link href={'/admin/expenses' as Route} className="link-neon">
            Expenses
          </Link>
        </p>
        <h1 className="mt-2 font-display text-3xl tracking-wide text-bone">{expense.vendor}</h1>
        {expense.transactionId && (
          <p className="mt-1 text-sm text-muted">Created from an imported statement row.</p>
        )}
      </div>

      <section className="panel p-5">
        <ExpenseForm
          categories={categories.map((c) => ({ id: c.id, name: c.name }))}
          cons={cons.map((c) => ({
            id: c.id,
            name: c.name,
            startDate: c.startDate,
            endDate: c.endDate
          }))}
          accounts={accounts.map((a) => ({ id: a.id, name: a.name }))}
          initial={{
            spentOn: expense.spentOn,
            amount: centsToDecimal(expense.amountCents),
            vendor: expense.vendor,
            categoryId: expense.categoryId,
            conId: expense.conId ?? '',
            accountId: expense.accountId ?? '',
            note: expense.note ?? ''
          }}
          updateAction={updateExpenseAction.bind(null, expense.id)}
        />
      </section>

      <section className="panel p-5">
        <h2 className="font-display text-xl tracking-wide text-bone">Receipts</h2>
        <ul className="mt-3 space-y-2 text-sm">
          {expense.receiptIds.length === 0 && <li className="text-muted">No receipt yet.</li>}
          {expense.receiptIds.map((rid, i) => (
            <li key={rid} className="flex items-center gap-4">
              <a
                href={`/admin/expenses/receipts/${rid}`}
                target="_blank"
                rel="noreferrer"
                className="link-neon"
              >
                Receipt {i + 1}
              </a>
              <form action={deleteReceiptAction.bind(null, expense.id, rid)}>
                <ConfirmButton message="Delete this receipt?">Delete</ConfirmButton>
              </form>
            </li>
          ))}
        </ul>
        <div className="mt-4">
          <ReceiptUpload expenseId={expense.id} />
        </div>
      </section>

      <form action={deleteExpenseAction.bind(null, expense.id)}>
        <ConfirmButton message="Delete this expense and its receipts? This cannot be undone.">
          Delete expense
        </ConfirmButton>
      </form>
    </div>
  )
}
