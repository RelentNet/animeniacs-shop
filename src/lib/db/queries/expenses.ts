import 'server-only'
import { db } from '@/lib/db/client'
import {
  type ExpenseAccount,
  type ExpenseCategory,
  type VendorRule,
  bankTransactions,
  cons,
  expenseAccounts,
  expenseCategories,
  expenseReceipts,
  expenses,
  statementImports,
  vendorRules
} from '@/lib/db/schema'
import type { ReportExpense } from '@/lib/expenses/reports'
import { validateSplit } from '@/lib/expenses/split'
import { and, asc, desc, eq, gte, ilike, inArray, isNull, lte, or, sql } from 'drizzle-orm'
import { z } from 'zod'
import { IsoDateSchema } from './cons'

// ---------------------------------------------------------------------------
// Input schemas
// ---------------------------------------------------------------------------

const Uuid = z.string().uuid()
const optText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .transform((s) => (s ? s : null))

export const AccountInputSchema = z.object({
  name: z.string().trim().min(1, 'Name is required.').max(100),
  kind: z.enum(['bank', 'card', 'cash']),
  last4: z
    .string()
    .trim()
    .regex(/^\d{4}$/, 'Last 4 must be 4 digits.')
    .nullable()
})

export const CsvMappingSchema = z
  .object({
    date: z.string().trim().min(1).max(100),
    description: z.string().trim().min(1).max(100),
    amount: z.string().trim().min(1).max(100).optional(),
    debit: z.string().trim().min(1).max(100).optional(),
    credit: z.string().trim().min(1).max(100).optional(),
    dateFormat: z.enum(['auto', 'mdy', 'dmy', 'ymd']),
    invertAmount: z.boolean()
  })
  .refine((m) => !!m.amount || (!!m.debit && !!m.credit), {
    message: 'Map one amount column, or both debit and credit columns.'
  })

export const CategoryInputSchema = z.object({
  name: z.string().trim().min(1).max(100),
  countsConCost: z.boolean(),
  isMaterials: z.boolean(),
  isFuel: z.boolean(),
  sort: z.number().int().min(0).max(10_000),
  active: z.boolean()
})

export const ExpenseInputSchema = z.object({
  spentOn: IsoDateSchema,
  amountCents: z.number().int().positive('Amount must be more than $0.').max(100_000_000),
  vendor: z.string().trim().min(1, 'Vendor is required.').max(200),
  categoryId: Uuid,
  conId: Uuid.nullable(),
  accountId: Uuid.nullable(),
  note: optText(2000)
})

export type ExpenseInput = z.infer<typeof ExpenseInputSchema>

export const RuleInputSchema = z
  .object({
    matchText: z.string().trim().min(2, 'Match text needs at least 2 characters.').max(100),
    action: z.enum(['categorize', 'ignore']),
    categoryId: Uuid.nullable()
  })
  .refine((r) => r.action === 'ignore' || !!r.categoryId, {
    message: 'Pick a category for a categorize rule.',
    path: ['categoryId']
  })

export type RuleInput = z.infer<typeof RuleInputSchema>

export const ExpenseFilterSchema = z.object({
  month: z
    .string()
    .regex(/^\d{4}-\d{2}$/)
    .optional(),
  categoryId: Uuid.optional(),
  /** a con id, or 'none' for expenses not tagged to any con */
  conId: z.union([Uuid, z.literal('none')]).optional(),
  accountId: Uuid.optional(),
  q: z.string().trim().max(100).optional()
})

export type ExpenseFilter = z.infer<typeof ExpenseFilterSchema>

const SplitPartSchema = z.object({
  amountCents: z.number().int().positive(),
  /** null = personal share (not an expense) */
  categoryId: Uuid.nullable(),
  conId: Uuid.nullable(),
  note: optText(500)
})

export const ImportRowSchema = z
  .object({
    fingerprint: z.string().min(1).max(100),
    externalId: z.string().max(255).nullable(),
    postedOn: IsoDateSchema,
    description: z.string().max(500),
    amountCents: z
      .number()
      .int()
      .refine((n) => n !== 0),
    action: z.enum(['expense', 'ignore', 'split', 'later']),
    categoryId: Uuid.nullable(),
    conId: Uuid.nullable(),
    vendor: z.string().trim().max(200).nullable(),
    note: optText(2000),
    splits: z.array(SplitPartSchema).max(20).optional(),
    rule: RuleInputSchema.nullable().optional()
  })
  .superRefine((r, ctx) => {
    if (r.action === 'expense' && !r.categoryId) {
      ctx.addIssue({ code: 'custom', message: `Pick a category for "${r.description}".` })
    }
    if (r.action === 'split') {
      const err = validateSplit(r.amountCents, r.splits ?? [])
      if (err) ctx.addIssue({ code: 'custom', message: `${r.description}: ${err}` })
    }
  })

export type ImportRow = z.infer<typeof ImportRowSchema>

export const ImportCommitSchema = z.object({
  accountId: Uuid,
  filename: z.string().trim().min(1).max(255),
  format: z.enum(['csv', 'ofx']),
  rows: z.array(ImportRowSchema).max(5000)
})

export type ImportCommit = z.infer<typeof ImportCommitSchema>

// ---------------------------------------------------------------------------
// Accounts
// ---------------------------------------------------------------------------

export async function listAccounts(includeInactive = false): Promise<ExpenseAccount[]> {
  const q = db.select().from(expenseAccounts)
  return (includeInactive ? q : q.where(eq(expenseAccounts.active, true))).orderBy(
    asc(expenseAccounts.name)
  )
}

export async function getAccount(id: string): Promise<ExpenseAccount | null> {
  if (!Uuid.safeParse(id).success) return null
  const rows = await db.select().from(expenseAccounts).where(eq(expenseAccounts.id, id)).limit(1)
  return rows[0] ?? null
}

export async function createAccount(input: z.infer<typeof AccountInputSchema>): Promise<string> {
  const v = AccountInputSchema.parse(input)
  const [row] = await db.insert(expenseAccounts).values(v).returning({ id: expenseAccounts.id })
  if (!row) throw new Error('Insert returned no row.')
  return row.id
}

export async function setAccountActive(id: string, active: boolean): Promise<void> {
  await db
    .update(expenseAccounts)
    .set({ active })
    .where(eq(expenseAccounts.id, Uuid.parse(id)))
}

export async function saveAccountMapping(
  id: string,
  mapping: z.infer<typeof CsvMappingSchema>
): Promise<void> {
  const m = CsvMappingSchema.parse(mapping)
  await db
    .update(expenseAccounts)
    .set({ csvMapping: m })
    .where(eq(expenseAccounts.id, Uuid.parse(id)))
}

// ---------------------------------------------------------------------------
// Categories
// ---------------------------------------------------------------------------

export async function listCategories(includeInactive = false): Promise<ExpenseCategory[]> {
  const q = db.select().from(expenseCategories)
  return (includeInactive ? q : q.where(eq(expenseCategories.active, true))).orderBy(
    asc(expenseCategories.sort),
    asc(expenseCategories.name)
  )
}

export async function createCategory(input: z.infer<typeof CategoryInputSchema>): Promise<void> {
  await db.insert(expenseCategories).values(CategoryInputSchema.parse(input))
}

export async function updateCategory(
  id: string,
  input: z.infer<typeof CategoryInputSchema>
): Promise<void> {
  await db
    .update(expenseCategories)
    .set(CategoryInputSchema.parse(input))
    .where(eq(expenseCategories.id, Uuid.parse(id)))
}

// ---------------------------------------------------------------------------
// Expenses + receipts
// ---------------------------------------------------------------------------

export interface ExpenseRow {
  id: string
  spentOn: string
  amountCents: number
  vendor: string
  categoryId: string
  categoryName: string
  conId: string | null
  conName: string | null
  accountId: string | null
  accountName: string | null
  transactionId: string | null
  note: string | null
  receiptIds: string[]
}

function monthRange(month: string): [string, string] {
  const [y, m] = month.split('-').map(Number) as [number, number]
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate()
  return [`${month}-01`, `${month}-${String(last).padStart(2, '0')}`]
}

export async function listExpenses(filter: ExpenseFilter, limit = 500): Promise<ExpenseRow[]> {
  const f = ExpenseFilterSchema.parse(filter)
  const conds = []
  if (f.month) {
    const [from, to] = monthRange(f.month)
    conds.push(gte(expenses.spentOn, from), lte(expenses.spentOn, to))
  }
  if (f.categoryId) conds.push(eq(expenses.categoryId, f.categoryId))
  if (f.conId === 'none') conds.push(isNull(expenses.conId))
  else if (f.conId) conds.push(eq(expenses.conId, f.conId))
  if (f.accountId) conds.push(eq(expenses.accountId, f.accountId))
  if (f.q) {
    const like = `%${f.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`
    const either = or(ilike(expenses.vendor, like), ilike(expenses.note, like))
    if (either) conds.push(either)
  }
  const rows = await db
    .select({
      id: expenses.id,
      spentOn: expenses.spentOn,
      amountCents: expenses.amountCents,
      vendor: expenses.vendor,
      categoryId: expenses.categoryId,
      categoryName: expenseCategories.name,
      conId: expenses.conId,
      conName: cons.name,
      accountId: expenses.accountId,
      accountName: expenseAccounts.name,
      transactionId: expenses.transactionId,
      note: expenses.note
    })
    .from(expenses)
    .innerJoin(expenseCategories, eq(expenses.categoryId, expenseCategories.id))
    .leftJoin(cons, eq(expenses.conId, cons.id))
    .leftJoin(expenseAccounts, eq(expenses.accountId, expenseAccounts.id))
    .where(conds.length ? and(...conds) : undefined)
    .orderBy(desc(expenses.spentOn), desc(expenses.createdAt))
    .limit(limit)
  const receipts =
    rows.length === 0
      ? []
      : await db
          .select({ id: expenseReceipts.id, expenseId: expenseReceipts.expenseId })
          .from(expenseReceipts)
          .where(
            inArray(
              expenseReceipts.expenseId,
              rows.map((r) => r.id)
            )
          )
  return rows.map((r) => ({
    ...r,
    receiptIds: receipts.filter((x) => x.expenseId === r.id).map((x) => x.id)
  }))
}

export async function getExpense(id: string): Promise<ExpenseRow | null> {
  if (!Uuid.safeParse(id).success) return null
  const rows = await db
    .select({
      id: expenses.id,
      spentOn: expenses.spentOn,
      amountCents: expenses.amountCents,
      vendor: expenses.vendor,
      categoryId: expenses.categoryId,
      categoryName: expenseCategories.name,
      conId: expenses.conId,
      conName: cons.name,
      accountId: expenses.accountId,
      accountName: expenseAccounts.name,
      transactionId: expenses.transactionId,
      note: expenses.note
    })
    .from(expenses)
    .innerJoin(expenseCategories, eq(expenses.categoryId, expenseCategories.id))
    .leftJoin(cons, eq(expenses.conId, cons.id))
    .leftJoin(expenseAccounts, eq(expenses.accountId, expenseAccounts.id))
    .where(eq(expenses.id, id))
    .limit(1)
  const row = rows[0]
  if (!row) return null
  const receipts = await db
    .select({ id: expenseReceipts.id })
    .from(expenseReceipts)
    .where(eq(expenseReceipts.expenseId, id))
  return { ...row, receiptIds: receipts.map((r) => r.id) }
}

export async function createExpense(
  input: ExpenseInput,
  createdBy: string | null
): Promise<string> {
  const v = ExpenseInputSchema.parse(input)
  const [row] = await db
    .insert(expenses)
    .values({ ...v, createdBy })
    .returning({ id: expenses.id })
  if (!row) throw new Error('Insert returned no row.')
  return row.id
}

export async function updateExpense(id: string, input: ExpenseInput): Promise<void> {
  const v = ExpenseInputSchema.parse(input)
  await db
    .update(expenses)
    .set({ ...v, updatedAt: new Date() })
    .where(eq(expenses.id, Uuid.parse(id)))
}

/** Delete an expense (receipts cascade). A statement row it came from stays. */
export async function deleteExpense(id: string): Promise<void> {
  await db.delete(expenses).where(eq(expenses.id, Uuid.parse(id)))
}

export const RECEIPT_MIMES = ['image/webp', 'application/pdf'] as const

export async function addReceipt(input: {
  expenseId: string
  mime: (typeof RECEIPT_MIMES)[number]
  bytes: Buffer
}): Promise<string> {
  const expenseId = Uuid.parse(input.expenseId)
  const mime = z.enum(RECEIPT_MIMES).parse(input.mime)
  const [row] = await db
    .insert(expenseReceipts)
    .values({ expenseId, mime, bytes: input.bytes, size: input.bytes.length })
    .returning({ id: expenseReceipts.id })
  if (!row) throw new Error('Insert returned no row.')
  return row.id
}

export async function getReceipt(
  id: string
): Promise<{ id: string; mime: string; bytes: Buffer; size: number } | null> {
  if (!Uuid.safeParse(id).success) return null
  const rows = await db
    .select({
      id: expenseReceipts.id,
      mime: expenseReceipts.mime,
      bytes: expenseReceipts.bytes,
      size: expenseReceipts.size
    })
    .from(expenseReceipts)
    .where(eq(expenseReceipts.id, id))
    .limit(1)
  return rows[0] ?? null
}

export async function deleteReceipt(id: string): Promise<void> {
  await db.delete(expenseReceipts).where(eq(expenseReceipts.id, Uuid.parse(id)))
}

// ---------------------------------------------------------------------------
// Vendor rules
// ---------------------------------------------------------------------------

export type RuleRow = VendorRule & { categoryName: string | null }

export async function listRules(): Promise<RuleRow[]> {
  return db
    .select({
      id: vendorRules.id,
      matchText: vendorRules.matchText,
      categoryId: vendorRules.categoryId,
      action: vendorRules.action,
      createdAt: vendorRules.createdAt,
      categoryName: expenseCategories.name
    })
    .from(vendorRules)
    .leftJoin(expenseCategories, eq(vendorRules.categoryId, expenseCategories.id))
    .orderBy(asc(vendorRules.matchText))
}

/** Create a rule; an existing rule with the same text (any case) is replaced. */
export async function createRule(input: RuleInput): Promise<void> {
  const v = RuleInputSchema.parse(input)
  await db.transaction(async (tx) => {
    await tx.delete(vendorRules).where(sql`lower(${vendorRules.matchText}) = lower(${v.matchText})`)
    await tx.insert(vendorRules).values({
      matchText: v.matchText,
      action: v.action,
      categoryId: v.action === 'ignore' ? null : v.categoryId
    })
  })
}

export async function deleteRule(id: string): Promise<void> {
  await db.delete(vendorRules).where(eq(vendorRules.id, Uuid.parse(id)))
}

// ---------------------------------------------------------------------------
// Statement import
// ---------------------------------------------------------------------------

/** Which of these fingerprints are already stored for the account. */
export async function existingFingerprints(
  accountId: string,
  prints: string[]
): Promise<Set<string>> {
  if (prints.length === 0) return new Set()
  const found = new Set<string>()
  for (let i = 0; i < prints.length; i += 1000) {
    const rows = await db
      .select({ fingerprint: bankTransactions.fingerprint })
      .from(bankTransactions)
      .where(
        and(
          eq(bankTransactions.accountId, Uuid.parse(accountId)),
          inArray(bankTransactions.fingerprint, prints.slice(i, i + 1000))
        )
      )
    for (const r of rows) found.add(r.fingerprint)
  }
  return found
}

export interface CommitResult {
  importId: string
  imported: number
  duplicates: number
  expensesCreated: number
  rulesCreated: number
}

function statusFor(row: ImportRow): 'unreviewed' | 'expense' | 'ignored' {
  if (row.action === 'later') return 'unreviewed'
  if (row.action === 'ignore') return 'ignored'
  if (row.action === 'split' && (row.splits ?? []).every((p) => !p.categoryId)) return 'ignored'
  return 'expense'
}

/**
 * Save a previewed statement in ONE transaction: the import record, every new
 * statement row (`ON CONFLICT DO NOTHING` on account+fingerprint, so duplicates
 * — even ones that slipped past the preview — are skipped), the expenses for
 * Expense/Split rows, and any "always do this" rules.
 */
export async function commitImport(
  input: ImportCommit,
  uploadedBy: string | null
): Promise<CommitResult> {
  const v = ImportCommitSchema.parse(input)
  return db.transaction(async (tx) => {
    const [imp] = await tx
      .insert(statementImports)
      .values({
        accountId: v.accountId,
        filename: v.filename,
        format: v.format,
        rowCount: v.rows.length,
        uploadedBy
      })
      .returning({ id: statementImports.id })
    if (!imp) throw new Error('Could not record the import.')

    let imported = 0
    let expensesCreated = 0
    for (const row of v.rows) {
      const [txn] = await tx
        .insert(bankTransactions)
        .values({
          accountId: v.accountId,
          importId: imp.id,
          postedOn: row.postedOn,
          description: row.description,
          amountCents: row.amountCents,
          externalId: row.externalId,
          fingerprint: row.fingerprint,
          status: statusFor(row)
        })
        .onConflictDoNothing({ target: [bankTransactions.accountId, bankTransactions.fingerprint] })
        .returning({ id: bankTransactions.id })
      if (!txn) continue // duplicate
      imported += 1

      const vendor = (row.vendor || row.description).slice(0, 200)
      const parts =
        row.action === 'expense' && row.categoryId
          ? [
              {
                amountCents: Math.abs(row.amountCents),
                categoryId: row.categoryId,
                conId: row.conId,
                note: row.note
              }
            ]
          : row.action === 'split'
            ? (row.splits ?? []).filter((p) => p.categoryId)
            : []
      for (const p of parts) {
        if (!p.categoryId) continue
        await tx.insert(expenses).values({
          spentOn: row.postedOn,
          amountCents: p.amountCents,
          vendor,
          categoryId: p.categoryId,
          conId: p.conId,
          accountId: v.accountId,
          transactionId: txn.id,
          note: p.note,
          createdBy: uploadedBy
        })
        expensesCreated += 1
      }
    }

    // "Always do this" rules: one per text (last wins), replacing older ones.
    const rules = new Map<string, RuleInput>()
    for (const row of v.rows) {
      if (row.rule) rules.set(row.rule.matchText.toLowerCase(), row.rule)
    }
    for (const r of rules.values()) {
      await tx
        .delete(vendorRules)
        .where(sql`lower(${vendorRules.matchText}) = lower(${r.matchText})`)
      await tx.insert(vendorRules).values({
        matchText: r.matchText,
        action: r.action,
        categoryId: r.action === 'ignore' ? null : r.categoryId
      })
    }

    await tx
      .update(statementImports)
      .set({ importedCount: imported })
      .where(eq(statementImports.id, imp.id))

    return {
      importId: imp.id,
      imported,
      duplicates: v.rows.length - imported,
      expensesCreated,
      rulesCreated: rules.size
    }
  })
}

export interface ImportHistoryRow {
  id: string
  accountName: string
  filename: string
  format: string
  rowCount: number
  importedCount: number
  createdAt: Date
}

export async function listRecentImports(limit = 10): Promise<ImportHistoryRow[]> {
  return db
    .select({
      id: statementImports.id,
      accountName: expenseAccounts.name,
      filename: statementImports.filename,
      format: statementImports.format,
      rowCount: statementImports.rowCount,
      importedCount: statementImports.importedCount,
      createdAt: statementImports.createdAt
    })
    .from(statementImports)
    .innerJoin(expenseAccounts, eq(statementImports.accountId, expenseAccounts.id))
    .orderBy(desc(statementImports.createdAt))
    .limit(limit)
}

export async function countUnreviewed(): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(bankTransactions)
    .where(eq(bankTransactions.status, 'unreviewed'))
  return Number(row?.n ?? 0)
}

export interface UnreviewedRow {
  id: string
  postedOn: string
  description: string
  amountCents: number
  accountId: string
  accountName: string
}

export async function listUnreviewed(limit = 200): Promise<UnreviewedRow[]> {
  return db
    .select({
      id: bankTransactions.id,
      postedOn: bankTransactions.postedOn,
      description: bankTransactions.description,
      amountCents: bankTransactions.amountCents,
      accountId: bankTransactions.accountId,
      accountName: expenseAccounts.name
    })
    .from(bankTransactions)
    .innerJoin(expenseAccounts, eq(bankTransactions.accountId, expenseAccounts.id))
    .where(eq(bankTransactions.status, 'unreviewed'))
    .orderBy(asc(bankTransactions.postedOn))
    .limit(limit)
}

export const DecideInputSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('ignore') }),
  z.object({
    action: z.literal('expense'),
    categoryId: Uuid,
    conId: Uuid.nullable(),
    vendor: z.string().trim().max(200).nullable()
  })
])

/** Resolve an unreviewed statement row: Ignore it, or turn it into one expense. */
export async function decideTransaction(
  id: string,
  input: z.infer<typeof DecideInputSchema>,
  decidedBy: string | null
): Promise<void> {
  const v = DecideInputSchema.parse(input)
  await db.transaction(async (tx) => {
    const [txn] = await tx
      .select()
      .from(bankTransactions)
      .where(
        and(eq(bankTransactions.id, Uuid.parse(id)), eq(bankTransactions.status, 'unreviewed'))
      )
      .limit(1)
    if (!txn) throw new Error('That statement row was already reviewed.')
    if (v.action === 'expense') {
      await tx.insert(expenses).values({
        spentOn: txn.postedOn,
        amountCents: Math.abs(txn.amountCents),
        vendor: (v.vendor || txn.description).slice(0, 200),
        categoryId: v.categoryId,
        conId: v.conId,
        accountId: txn.accountId,
        transactionId: txn.id,
        createdBy: decidedBy
      })
    }
    await tx
      .update(bankTransactions)
      .set({ status: v.action === 'expense' ? 'expense' : 'ignored' })
      .where(eq(bankTransactions.id, txn.id))
  })
}

// ---------------------------------------------------------------------------
// Reports
// ---------------------------------------------------------------------------

export interface ReportExpenseRow extends ReportExpense {
  vendor: string
  note: string | null
}

export async function getReportExpenses(year: number): Promise<ReportExpenseRow[]> {
  const y = z.number().int().min(2000).max(2100).parse(year)
  return db
    .select({
      spentOn: expenses.spentOn,
      amountCents: expenses.amountCents,
      vendor: expenses.vendor,
      note: expenses.note,
      categoryName: expenseCategories.name,
      categorySort: expenseCategories.sort,
      isFuel: expenseCategories.isFuel,
      conId: expenses.conId,
      conName: cons.name,
      accountName: expenseAccounts.name
    })
    .from(expenses)
    .innerJoin(expenseCategories, eq(expenses.categoryId, expenseCategories.id))
    .leftJoin(cons, eq(expenses.conId, cons.id))
    .leftJoin(expenseAccounts, eq(expenses.accountId, expenseAccounts.id))
    .where(and(gte(expenses.spentOn, `${y}-01-01`), lte(expenses.spentOn, `${y}-12-31`)))
    .orderBy(asc(expenses.spentOn))
}

/** Years with any expense, newest first. */
export async function listExpenseYears(): Promise<number[]> {
  const rows = await db
    .select({ y: sql<number>`distinct extract(year from ${expenses.spentOn})::int` })
    .from(expenses)
  return rows.map((r) => Number(r.y)).sort((a, b) => b - a)
}
