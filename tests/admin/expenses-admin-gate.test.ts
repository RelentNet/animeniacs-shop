import { afterEach, describe, expect, it, vi } from 'vitest'

/*
 * Every P1 mutation and every (admin) ROUTE HANDLER re-checks admin itself —
 * route handlers are not covered by the (admin) layout gate. These tests run
 * them as a signed-in NON-admin and assert nothing reaches the query layer.
 */

const roles = { current: [] as string[] }
vi.mock('@/lib/auth/get-current-user', () => ({
  getCurrentUser: async () => ({
    isAuthenticated: true,
    userId: 'u-1',
    email: 'someone@example.com',
    name: null,
    roles: roles.current
  })
}))

const createExpense = vi.fn()
const commitImport = vi.fn()
const getReceipt = vi.fn()
const createCon = vi.fn()
const createTrip = vi.fn()
vi.mock('@/lib/db/queries/expenses', async (orig) => ({
  ...(await orig<typeof import('@/lib/db/queries/expenses')>()),
  createExpense,
  commitImport,
  getReceipt
}))
vi.mock('@/lib/db/queries/cons', async (orig) => ({
  ...(await orig<typeof import('@/lib/db/queries/cons')>()),
  createCon
}))
vi.mock('@/lib/db/queries/mileage', async (orig) => ({
  ...(await orig<typeof import('@/lib/db/queries/mileage')>()),
  createTrip
}))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
// Keep the Square SDK out of this test's import graph (slow to load, unused here).
vi.mock('@/lib/square/mobile-sales', () => ({
  fetchMobileSales: vi.fn(),
  mobileLocationId: () => null,
  mobileSalesForDates: vi.fn()
}))

function form(fields: Record<string, string>): FormData {
  const fd = new FormData()
  for (const [k, v] of Object.entries(fields)) fd.set(k, v)
  return fd
}

afterEach(() => {
  roles.current = []
  vi.clearAllMocks()
})

const U = '11111111-1111-4111-8111-111111111111'

describe('P1 admin re-checks (non-admin caller)', () => {
  it('createExpenseAction refuses', async () => {
    const { createExpenseAction } = await import('@/app/(admin)/admin/expenses/actions')
    const r = await createExpenseAction(
      form({ spentOn: '2026-12-01', amount: '10', vendor: 'X', categoryId: U })
    )
    expect(r.error).toBe('Not authorized.')
    expect(createExpense).not.toHaveBeenCalled()
  })

  it('createConAction refuses', async () => {
    const { createConAction } = await import('@/app/(admin)/admin/cons/actions')
    const r = await createConAction({}, form({ name: 'X', startDate: '2026-12-01' }))
    expect(r.error).toBe('Not authorized.')
    expect(createCon).not.toHaveBeenCalled()
  })

  it('createTripAction refuses', async () => {
    const { createTripAction } = await import('@/app/(admin)/admin/mileage/actions')
    const r = await createTripAction(
      {},
      form({ tripOn: '2026-12-01', fromPlace: 'a', toPlace: 'b', purpose: 'c', miles: '5' })
    )
    expect(r.error).toBe('Not authorized.')
    expect(createTrip).not.toHaveBeenCalled()
  })

  it('import commit route returns 403', async () => {
    const { POST } = await import('@/app/(admin)/admin/expenses/import/commit/route')
    const res = await POST(
      new Request('http://x/admin/expenses/import/commit', { method: 'POST', body: '{}' })
    )
    expect(res.status).toBe(403)
    expect(commitImport).not.toHaveBeenCalled()
  })

  it('import parse route returns 403', async () => {
    const { POST } = await import('@/app/(admin)/admin/expenses/import/parse/route')
    const res = await POST(new Request('http://x/admin/expenses/import/parse', { method: 'POST' }))
    expect(res.status).toBe(403)
  })

  it('receipt download returns 403 and never reads the receipt', async () => {
    const { GET } = await import('@/app/(admin)/admin/expenses/receipts/[id]/route')
    const res = await GET(new Request('http://x'), { params: { id: U } })
    expect(res.status).toBe(403)
    expect(getReceipt).not.toHaveBeenCalled()
  })

  it('CSV export returns 403', async () => {
    const { GET } = await import('@/app/(admin)/admin/expenses/reports/export/route')
    const res = await GET(new Request('http://x/admin/expenses/reports/export?kind=tax&year=2026'))
    expect(res.status).toBe(403)
  })
})

describe('P1 admin happy paths (mocked DB)', () => {
  it('createExpenseAction converts dollars to integer cents', async () => {
    roles.current = ['admin']
    createExpense.mockResolvedValueOnce('e-1')
    const { createExpenseAction } = await import('@/app/(admin)/admin/expenses/actions')
    const r = await createExpenseAction(
      form({ spentOn: '2026-12-01', amount: '$1,234.56', vendor: 'Marriott', categoryId: U })
    )
    expect(r).toEqual({ ok: 'Saved Marriott.', expenseId: 'e-1' })
    expect(createExpense).toHaveBeenCalledWith(
      expect.objectContaining({ amountCents: 123456, conId: null, accountId: null }),
      'u-1'
    )
  })

  it('createTripAction doubles a round trip before saving', async () => {
    roles.current = ['admin']
    createTrip.mockResolvedValueOnce('t-1')
    const mileage = await import('@/lib/db/queries/mileage')
    vi.spyOn(mileage, 'listMileageRates').mockResolvedValue([])
    const { createTripAction } = await import('@/app/(admin)/admin/mileage/actions')
    const r = await createTripAction(
      {},
      form({
        tripOn: '2026-12-01',
        fromPlace: 'Studio',
        toPlace: 'Center',
        purpose: 'Load-in',
        miles: '21.3',
        roundTrip: 'on'
      })
    )
    expect(r.error).toBeUndefined()
    expect(createTrip).toHaveBeenCalledWith(
      expect.objectContaining({ milesTenths: 426, roundTrip: true }),
      'u-1'
    )
  })
})
