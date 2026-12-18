import { ConInputSchema, IsoDateSchema } from '@/lib/db/queries/cons'
import {
  AccountInputSchema,
  CsvMappingSchema,
  ExpenseFilterSchema,
  ExpenseInputSchema,
  ImportRowSchema,
  RuleInputSchema
} from '@/lib/db/queries/expenses'
import { RateInputSchema, TripInputSchema } from '@/lib/db/queries/mileage'
import { describe, expect, it } from 'vitest'

const U1 = '11111111-1111-4111-8111-111111111111'
const U2 = '22222222-2222-4222-8222-222222222222'

describe('IsoDateSchema / ConInputSchema', () => {
  const con = {
    name: 'Anime Fest',
    startDate: '2027-01-08',
    endDate: '2027-01-10',
    city: 'New Orleans',
    costOverrideCents: null,
    costsFinal: false,
    notes: null
  }

  it('accepts a valid con', () => {
    expect(ConInputSchema.safeParse(con).success).toBe(true)
  })

  it('rejects end before start, bad dates, blank name, negative override', () => {
    expect(ConInputSchema.safeParse({ ...con, endDate: '2027-01-07' }).success).toBe(false)
    expect(IsoDateSchema.safeParse('2027-13-01').success).toBe(false)
    expect(IsoDateSchema.safeParse('01/08/2027').success).toBe(false)
    expect(ConInputSchema.safeParse({ ...con, name: '  ' }).success).toBe(false)
    expect(ConInputSchema.safeParse({ ...con, costOverrideCents: -1 }).success).toBe(false)
    expect(ConInputSchema.safeParse({ ...con, costOverrideCents: 1.5 }).success).toBe(false)
  })
})

describe('ExpenseInputSchema', () => {
  const ok = {
    spentOn: '2026-12-01',
    amountCents: 1234,
    vendor: 'Marriott',
    categoryId: U1,
    conId: null,
    accountId: null,
    note: ''
  }
  it('accepts and blanks empty notes to null', () => {
    const r = ExpenseInputSchema.parse(ok)
    expect(r.note).toBeNull()
  })
  it('rejects zero/negative/fractional amounts and bad ids', () => {
    expect(ExpenseInputSchema.safeParse({ ...ok, amountCents: 0 }).success).toBe(false)
    expect(ExpenseInputSchema.safeParse({ ...ok, amountCents: -5 }).success).toBe(false)
    expect(ExpenseInputSchema.safeParse({ ...ok, amountCents: 1.5 }).success).toBe(false)
    expect(ExpenseInputSchema.safeParse({ ...ok, categoryId: 'nope' }).success).toBe(false)
  })
})

describe('AccountInputSchema / CsvMappingSchema', () => {
  it('last4 must be 4 digits', () => {
    expect(
      AccountInputSchema.safeParse({ name: 'Card', kind: 'card', last4: '1234' }).success
    ).toBe(true)
    expect(
      AccountInputSchema.safeParse({ name: 'Card', kind: 'card', last4: '12a4' }).success
    ).toBe(false)
    expect(AccountInputSchema.safeParse({ name: 'X', kind: 'crypto', last4: null }).success).toBe(
      false
    )
  })

  it('mapping needs one amount column or both debit and credit', () => {
    const base = { date: 'Date', description: 'Desc', dateFormat: 'auto', invertAmount: false }
    expect(CsvMappingSchema.safeParse({ ...base, amount: 'Amount' }).success).toBe(true)
    expect(CsvMappingSchema.safeParse({ ...base, debit: 'D', credit: 'C' }).success).toBe(true)
    expect(CsvMappingSchema.safeParse({ ...base, debit: 'D' }).success).toBe(false)
    expect(CsvMappingSchema.safeParse(base).success).toBe(false)
  })
})

describe('RuleInputSchema', () => {
  it('categorize needs a category; ignore does not', () => {
    expect(
      RuleInputSchema.safeParse({ matchText: 'MARRIOTT', action: 'categorize', categoryId: U1 })
        .success
    ).toBe(true)
    expect(
      RuleInputSchema.safeParse({ matchText: 'MARRIOTT', action: 'categorize', categoryId: null })
        .success
    ).toBe(false)
    expect(
      RuleInputSchema.safeParse({ matchText: 'TRANSFER', action: 'ignore', categoryId: null })
        .success
    ).toBe(true)
    expect(
      RuleInputSchema.safeParse({ matchText: 'x', action: 'ignore', categoryId: null }).success
    ).toBe(false)
  })
})

describe('ExpenseFilterSchema', () => {
  it('accepts none-con and month; rejects junk', () => {
    expect(ExpenseFilterSchema.safeParse({ month: '2026-12', conId: 'none' }).success).toBe(true)
    expect(ExpenseFilterSchema.safeParse({ month: '2026-1' }).success).toBe(false)
    expect(ExpenseFilterSchema.safeParse({ conId: 'other' }).success).toBe(false)
  })
})

describe('ImportRowSchema', () => {
  const row = {
    fingerprint: 'h:abc',
    externalId: null,
    postedOn: '2026-12-01',
    description: 'WALMART',
    amountCents: -10_000,
    action: 'expense' as const,
    categoryId: U1,
    conId: null,
    vendor: null,
    note: null
  }

  it('an expense row needs a category', () => {
    expect(ImportRowSchema.safeParse(row).success).toBe(true)
    expect(ImportRowSchema.safeParse({ ...row, categoryId: null }).success).toBe(false)
    expect(ImportRowSchema.safeParse({ ...row, action: 'ignore', categoryId: null }).success).toBe(
      true
    )
  })

  it('split rows must sum to the charge (personal share = null category)', () => {
    const split = {
      ...row,
      action: 'split' as const,
      splits: [
        { amountCents: 6_000, categoryId: U2, conId: null, note: null },
        { amountCents: 4_000, categoryId: null, conId: null, note: 'personal' }
      ]
    }
    expect(ImportRowSchema.safeParse(split).success).toBe(true)
    expect(
      ImportRowSchema.safeParse({
        ...split,
        splits: [{ amountCents: 6_000, categoryId: U2, conId: null, note: null }]
      }).success
    ).toBe(false)
  })

  it('rejects zero amounts', () => {
    expect(ImportRowSchema.safeParse({ ...row, amountCents: 0 }).success).toBe(false)
  })
})

describe('mileage schemas', () => {
  const trip = {
    tripOn: '2026-12-01',
    fromPlace: 'Studio',
    toPlace: 'Convention center',
    purpose: 'Load-in',
    milesTenths: 425,
    odometerStart: null,
    odometerEnd: null,
    roundTrip: true,
    vehicle: null,
    conId: null
  }

  it('trip needs positive tenths and text fields', () => {
    expect(TripInputSchema.safeParse(trip).success).toBe(true)
    expect(TripInputSchema.safeParse({ ...trip, milesTenths: 0 }).success).toBe(false)
    expect(TripInputSchema.safeParse({ ...trip, purpose: '' }).success).toBe(false)
  })

  it('rate is positive cents with up to 2 decimals', () => {
    expect(RateInputSchema.safeParse({ year: 2026, centsPerMile: '72.5' }).success).toBe(true)
    expect(RateInputSchema.safeParse({ year: 2026, centsPerMile: '0' }).success).toBe(false)
    expect(RateInputSchema.safeParse({ year: 2026, centsPerMile: '0.725' }).success).toBe(false)
    expect(RateInputSchema.safeParse({ year: 1999, centsPerMile: '50' }).success).toBe(false)
  })
})
