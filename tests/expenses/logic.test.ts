import { conCost } from '@/lib/expenses/con-cost'
import {
  addDays,
  clusterConsFromSales,
  dateInZone,
  rangesOverlap,
  suggestCon
} from '@/lib/expenses/cons'
import { mileageValueCents, rateForYear, toTenths, tripMilesTenths } from '@/lib/expenses/mileage'
import { byAccount, byCon, byMonthCategory, taxSummary, toCsv } from '@/lib/expenses/reports'
import type { ReportExpense } from '@/lib/expenses/reports'
import { applyRules, matchRule, suggestMatchText } from '@/lib/expenses/rules'
import { validateSplit } from '@/lib/expenses/split'
import { describe, expect, it } from 'vitest'

describe('applyRules / matchRule', () => {
  const rules = [
    { id: 'r1', matchText: 'amazon', action: 'categorize' as const, categoryId: 'materials' },
    { id: 'r2', matchText: 'Amazon Prime', action: 'categorize' as const, categoryId: 'software' },
    { id: 'r3', matchText: 'ONLINE TRANSFER', action: 'ignore' as const, categoryId: null },
    { id: 'r4', matchText: 'marriott', action: 'categorize' as const, categoryId: 'hotel' }
  ]

  it('longest match wins', () => {
    expect(matchRule('AMAZON PRIME*2K3', rules)?.id).toBe('r2')
    expect(matchRule('AMAZON.COM*AB12', rules)?.id).toBe('r1')
  })

  it('outflows default to expense, inflows to ignore, ignore rules win', () => {
    const out = applyRules(
      [
        { description: 'MARRIOTT NOLA', amountCents: -100 },
        { description: 'SQUARE DEPOSIT', amountCents: 5000 },
        { description: 'ONLINE TRANSFER TO SAV', amountCents: -2000 },
        { description: 'UNKNOWN', amountCents: -1 }
      ],
      rules
    )
    expect(out.map((r) => [r.action, r.categoryId, r.ruleId])).toEqual([
      ['expense', 'hotel', 'r4'],
      ['ignore', null, null],
      ['ignore', null, 'r3'],
      ['expense', null, null]
    ])
  })

  it('suggests a rule text from a description', () => {
    expect(suggestMatchText('MARRIOTT NEW ORLEANS #4412')).toBe('MARRIOTT NEW')
  })
})

describe('cons date helpers', () => {
  const cons = [
    { id: 'a', startDate: '2026-12-11', endDate: '2026-12-13' },
    { id: 'b', startDate: '2026-12-16', endDate: '2026-12-17' }
  ]

  it('suggestCon window is start −2 .. end +1', () => {
    expect(suggestCon('2026-12-08', cons)).toBeNull()
    expect(suggestCon('2026-12-09', cons)).toBe('a')
    expect(suggestCon('2026-12-12', cons)).toBe('a')
    expect(suggestCon('2026-12-14', cons)).toBe('a') // in a's +1 AND b's −2 → fewest days outside a con
    expect(suggestCon('2026-12-15', cons)).toBe('b')
    expect(suggestCon('2026-12-18', cons)).toBe('b')
    expect(suggestCon('2026-12-19', cons)).toBeNull()
  })

  it('prefers the con whose real dates contain the day', () => {
    const tight = [
      { id: 'x', startDate: '2026-12-10', endDate: '2026-12-10' },
      { id: 'y', startDate: '2026-12-11', endDate: '2026-12-12' }
    ]
    expect(suggestCon('2026-12-11', tight)).toBe('y')
  })

  it('rangesOverlap is inclusive', () => {
    expect(rangesOverlap(cons[0]!, { startDate: '2026-12-13', endDate: '2026-12-14' })).toBe(true)
    expect(rangesOverlap(cons[0]!, { startDate: '2026-12-14', endDate: '2026-12-15' })).toBe(false)
  })

  it('addDays crosses month/year ends', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(addDays('2027-03-01', -1)).toBe('2027-02-28')
  })

  it('dateInZone uses America/Chicago', () => {
    // 2026-12-12 03:30Z is still the 11th in Chicago (UTC−6).
    expect(dateInZone('2026-12-12T03:30:00Z')).toBe('2026-12-11')
    expect(dateInZone('2026-12-12T06:30:00Z')).toBe('2026-12-12')
  })
})

describe('clusterConsFromSales', () => {
  const sales = (day: string, n: number, hourUtc = 18) =>
    Array.from({ length: n }, () => ({
      closedAt: `${day}T${String(hourUtc).padStart(2, '0')}:00:00Z`,
      netCents: 1000
    }))

  it('splits on gaps > 2 days and drops groups under 10 orders', () => {
    const proposals = clusterConsFromSales([
      ...sales('2026-11-06', 6),
      ...sales('2026-11-07', 5),
      ...sales('2026-11-09', 4), // gap of 2 days → same con
      ...sales('2026-11-20', 3), // a pop-up: too few orders
      ...sales('2026-12-04', 12) // gap > 2 → new con
    ])
    expect(proposals).toEqual([
      {
        startDate: '2026-11-06',
        endDate: '2026-11-09',
        orderCount: 15,
        salesCents: 15000,
        saleDays: 3
      },
      {
        startDate: '2026-12-04',
        endDate: '2026-12-04',
        orderCount: 12,
        salesCents: 12000,
        saleDays: 1
      }
    ])
  })

  it('buckets late-night sales into the Chicago day', () => {
    // 2026-11-08 04:00Z = Nov 7 22:00 in Chicago.
    const p = clusterConsFromSales([...sales('2026-11-07', 9), ...sales('2026-11-08', 1, 4)])
    expect(p).toEqual([
      {
        startDate: '2026-11-07',
        endDate: '2026-11-07',
        orderCount: 10,
        salesCents: 10000,
        saleDays: 1
      }
    ])
  })
})

describe('mileage', () => {
  it('toTenths rounds to a tenth', () => {
    expect(toTenths('12.34')).toBe(123)
    expect(toTenths('12.35')).toBe(124)
    expect(toTenths('1,200')).toBe(12000)
    expect(toTenths('-3')).toBeNull()
  })

  it('miles, odometer and round trip', () => {
    expect(tripMilesTenths({ miles: '42.5', roundTrip: false })).toEqual({ tenths: 425 })
    expect(tripMilesTenths({ miles: '42.5', roundTrip: true })).toEqual({ tenths: 850 })
    expect(
      tripMilesTenths({ odometerStart: '10000.0', odometerEnd: '10120.4', roundTrip: false })
    ).toEqual({ tenths: 1204 })
    expect(
      tripMilesTenths({ odometerStart: '5', odometerEnd: '4', roundTrip: false }).error
    ).toMatch(/greater/)
    expect(tripMilesTenths({ odometerStart: '5', roundTrip: false }).error).toMatch(/both/)
    expect(tripMilesTenths({ miles: '', roundTrip: false }).error).toBeTruthy()
  })

  it('value = miles × the year rate, rounded half up; null with no rate', () => {
    expect(mileageValueCents(1000, '70.00')).toBe(7000) // 100.0 mi × 70¢
    expect(mileageValueCents(1, '72.50')).toBe(7) // 0.1 × 72.5 = 7.25
    expect(mileageValueCents(3, '72.50')).toBe(22) // 21.75 → 22
    expect(mileageValueCents(1000, null)).toBeNull()
    expect(rateForYear([{ year: 2026, centsPerMile: '72.50' }], 2027)).toBeNull()
  })
})

describe('conCost', () => {
  const base = {
    overrideCents: null,
    costsFinal: false,
    defaultCents: 200_000,
    vehicleMethod: 'mileage' as const,
    mileageCents: 40_000,
    expenses: [
      { amountCents: 90_000, countsConCost: true, isFuel: false }, // hotel
      { amountCents: 80_000, countsConCost: true, isFuel: false }, // booth
      { amountCents: 20_000, countsConCost: true, isFuel: false }, // food
      { amountCents: 6_000, countsConCost: true, isFuel: true }, // fuel
      { amountCents: 50_000, countsConCost: false, isFuel: false } // materials: never
    ]
  }

  it('actual = con-cost expenses (fuel excluded under mileage) + mileage', () => {
    const r = conCost(base)
    expect(r).toEqual({
      expensesCents: 190_000,
      fuelExcludedCents: 6_000,
      mileageCents: 40_000,
      actualCents: 230_000,
      costCents: 230_000,
      basis: 'actual'
    })
  })

  it('floors at the default until costs are final', () => {
    const r = conCost({ ...base, expenses: [], mileageCents: 10_000 })
    expect([r.costCents, r.basis]).toEqual([200_000, 'floor'])
    const f = conCost({ ...base, expenses: [], mileageCents: 10_000, costsFinal: true })
    expect([f.costCents, f.basis]).toEqual([10_000, 'final'])
  })

  it('override wins over everything', () => {
    expect(conCost({ ...base, overrideCents: 123, costsFinal: true }).costCents).toBe(123)
    expect(conCost({ ...base, overrideCents: 0 }).basis).toBe('override')
  })

  it('under actual gas: fuel counts and mileage does not', () => {
    const r = conCost({ ...base, vehicleMethod: 'actual' })
    expect([r.expensesCents, r.mileageCents, r.actualCents]).toEqual([196_000, 0, 196_000])
    expect(r.costCents).toBe(200_000)
  })
})

describe('validateSplit', () => {
  it('requires exact positive parts', () => {
    expect(validateSplit(-1000, [{ amountCents: 600 }, { amountCents: 400 }])).toBeNull()
    expect(validateSplit(-1000, [{ amountCents: 600 }, { amountCents: 300 }])).toMatch(/add up/)
    expect(validateSplit(-1000, [{ amountCents: 1200 }])).toMatch(/more than/)
    expect(validateSplit(-1000, [{ amountCents: 0 }, { amountCents: 1000 }])).toMatch(/positive/)
    expect(validateSplit(-1000, [])).toMatch(/at least/)
  })
})

describe('reports', () => {
  const e = (
    spentOn: string,
    amountCents: number,
    categoryName: string,
    extra: Partial<ReportExpense> = {}
  ): ReportExpense => ({
    spentOn,
    amountCents,
    categoryName,
    categorySort: categoryName === 'Hotel' ? 20 : categoryName === 'Fuel' ? 40 : 90,
    isFuel: categoryName === 'Fuel',
    conId: null,
    conName: null,
    accountName: null,
    ...extra
  })
  const rows = [
    e('2026-11-03', 10_000, 'Hotel', { conId: 'c1', conName: 'Con 1', accountName: 'Card' }),
    e('2026-11-20', 2_000, 'Ink'),
    e('2026-12-01', 5_000, 'Hotel', { conId: 'c1', conName: 'Con 1', accountName: 'Card' }),
    e('2026-12-02', 3_000, 'Fuel', { accountName: 'Checking' })
  ]

  it('month × category', () => {
    const r = byMonthCategory(rows)
    expect(r.months).toEqual(['2026-11', '2026-12'])
    expect(r.rows.map((x) => [x.category, x.totalCents])).toEqual([
      ['Hotel', 15_000],
      ['Fuel', 3_000],
      ['Ink', 2_000]
    ])
    expect(r.monthTotals).toEqual({ '2026-11': 12_000, '2026-12': 8_000 })
    expect(r.totalCents).toBe(20_000)
  })

  it('by con and by account', () => {
    expect(byCon(rows).map((g) => [g.label, g.totalCents])).toEqual([
      ['Con 1', 15_000],
      ['No con', 5_000]
    ])
    expect(byAccount(rows).map((g) => g.label)).toContain('No account (cash / manual)')
  })

  it('tax summary excludes fuel under mileage and adds mileage value', () => {
    const t = taxSummary(
      rows,
      [
        { tenths: 1000, valueCents: 7000 },
        { tenths: 5, valueCents: null }
      ],
      'mileage'
    )
    expect(t.expensesCents).toBe(17_000)
    expect(t.fuelExcludedCents).toBe(3_000)
    expect(t.mileageCents).toBe(7_000)
    expect(t.mileageTenths).toBe(1005)
    expect(t.tripsMissingRate).toBe(1)
    expect(t.totalCents).toBe(24_000)
    expect(t.categories.find((c) => c.category === 'Fuel')?.excluded).toBe(true)
    const a = taxSummary(rows, [{ tenths: 1000, valueCents: 7000 }], 'actual')
    expect([a.expensesCents, a.mileageCents, a.totalCents]).toEqual([20_000, 0, 20_000])
  })

  it('toCsv quotes and guards against formula injection', () => {
    expect(toCsv([['a,b', '=HYPERLINK("x")', 12, null, '-cmd', 'He said "hi"']])).toBe(
      `"a,b","'=HYPERLINK(""x"")",12,,'-cmd,"He said ""hi"""\r\n`
    )
  })
})
