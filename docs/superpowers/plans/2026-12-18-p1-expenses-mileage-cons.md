# P1 — Expenses, mileage & cons — implementation plan

Spec: [`2026-12-18-con-profit-commissions-expenses-design.md`](../specs/2026-12-18-con-profit-commissions-expenses-design.md)
§3 (expenses & mileage), §4.1 (cons + con cost), §6 (durable tables only), §8
(expense/mileage/cons rows), §9 P1. Branch `claude/p1-expenses-mileage-cons-eb3137`.

**Out of P1 (do not build):** `piece_costs`, `printers`, `con_results`, any
`commission_earnings` change, `productType`, commission columns on the con
sheet, the 30% switch. `src/lib/commissions/*` is not touched.

## Ground rules

- Integer cents everywhere. Mileage miles are `numeric(7,1)` (tenths) and the
  IRS rate `numeric(6,2)` (cents per mile); the value is computed in integer
  tenths × hundredths and rounded once (half up).
- `(admin)` pages keep `export const dynamic = 'force-dynamic'`; the `(admin)`
  layout gates pages; every server action and every route handler re-checks
  `getCurrentUser().roles.includes('admin')` itself (route handlers are NOT
  covered by the layout).
- Statements and receipts are untrusted: size-capped, parsed in memory, never
  rendered as HTML, never written to disk (and never under `public/`).
- Uploads go through **route handlers**, not server actions: Next's server-action
  body limit is 1 MB and raising it would raise it for public actions too.
- No new env var. Settings via `site_settings`: `cons.defaultCostCents`
  (200000 when unset), `vehicle.method` (`'mileage'` when unset).

## Task 1 — Schema + one migration

`src/lib/db/schema.ts`: add `cons`, `expense_accounts`, `statement_imports`,
`bank_transactions` (UNIQUE(account_id, fingerprint)), `expense_categories`
(+ `is_fuel`), `expenses` (CHECK amount > 0), `expense_receipts` (`bytea` via
`customType`), `vendor_rules`, `mileage_trips`, `mileage_rates` (year PK).
CHECKs mirror the TS enums (repo convention). FKs: expense → con/account/
transaction `ON DELETE SET NULL`; receipt → expense `CASCADE`; transaction →
account `CASCADE`, → import `SET NULL`; trip → con `SET NULL`.

`corepack pnpm db:generate` → one migration; append the §3.4 category seed
(`INSERT … ON CONFLICT (name) DO NOTHING`) to the generated SQL.

## Task 2 — Pure helpers (`src/lib/expenses/`, TDD, `tests/expenses/`)

| File | Exports | Tests |
|---|---|---|
| `money.ts` | `parseMoneyToCents` (`$1,234.56`, `(12.00)`, `-5`, `1.234,56` rejected) | edge formats |
| `csv.ts` | `splitCsv` (RFC-4180 quotes), `parseCsv(text, mapping)` → `ParsedTxn[]`; mapping = `{date, description, amount}` or `{date, description, debit, credit}` + `dateFormat` + `invertAmount` | single amount, debit/credit, quoted commas, bad rows reported not thrown |
| `ofx.ts` | `parseOfx(text)` — OFX 1.x SGML (unclosed tags) and 2.x XML / QFX; reads `STMTTRN` DTPOSTED/TRNAMT/FITID/NAME/MEMO | SGML, XML, QFX samples |
| `fingerprint.ts` | `normalizeDescription`, `fingerprintRows(rows)` → FITID when present else sha256(`date|amount|desc|occurrence`) | re-import same rows → same prints; two identical same-day charges → 2 distinct prints |
| `rules.ts` | `applyRules(rows, rules)` — case-insensitive contains, longest match wins; `categorize` vs `ignore`; outflow→`expense`, inflow→`ignore` defaults | precedence, ignore rule, inflow default |
| `cons.ts` | `suggestCon(date, cons)` (start −2 … end +1, prefer the con whose real dates contain the day), `rangesOverlap`, `clusterConsFromSales(isoTimes, tz)` (America/Chicago days, gap > 2 days splits, ≥ 10 orders kept) | window edges, Chicago midnight edge, clustering |
| `mileage.ts` | `tripMiles({miles, odometerStart, odometerEnd, roundTrip})` (tenths), `mileageValueCents(tenths, rate)` (null when no rate) | odometer, round trip, rounding |
| `con-cost.ts` | `conCost({overrideCents, costsFinal, defaultCents, expenses, mileageCents, vehicleMethod})` → `{expensesCents, mileageCents, actualCents, costCents, basis}` | override, floor, final, Fuel excluded under mileage, mileage excluded under actual |
| `split.ts` | `validateSplit(totalCents, parts)` | sums must match exactly |
| `reports.ts` | `byMonthCategory`, `byCon`, `byAccount`, `taxSummary`, `toCsv` (formula-injection guarded) | totals, guard |

## Task 3 — Queries (`src/lib/db/queries/{cons,expenses,mileage}.ts`)

Each with exported Zod input schemas (tested in `tests/db/expenses-schemas.test.ts`).
- `cons.ts`: list (with cost inputs), get, create/update (refuse overlap →
  `ConOverlapError`), delete, `getConSheet(id)` (itemized expenses + trips +
  rates), settings read/write (`cons.defaultCostCents`, `vehicle.method`).
- `expenses.ts`: accounts CRUD + mapping save; categories list/update/create;
  expenses list (filters: month, category, con, account) / create / update /
  delete; receipts insert/get/delete; rules CRUD; `existingFingerprints`;
  `commitImport` (one transaction: import row, `ON CONFLICT DO NOTHING`
  transactions, expenses for kept rows, rules); unreviewed list + decide; report
  row loaders.
- `mileage.ts`: trips list/create/delete, rates list/upsert/delete.

Square read for "find cons from sales": `src/lib/square/mobile-sales.ts` —
COMPLETED orders at `SQUARE_MOBILE_LOCATION_ID`, returns `closedAt` + net
totals. Read-only; env-driven client (sandbox locally).

## Task 4 — Admin pages

- Nav: add Expenses, Mileage, Cons tabs.
- `/admin/expenses`: filters, list, manual-add form (receipt posted to
  `POST /admin/expenses/[id]/receipt` after the expense is created), edit/delete,
  unreviewed count + review list (Expense/Ignore per unreviewed transaction),
  categories editor (flags), accounts link.
- `/admin/expenses/import`: accounts (add), wizard: account → upload
  (`POST /admin/expenses/import/parse`) → mapping (first time; saved on the
  account) → preview (suggested category/con, duplicates marked + skipped,
  Expense/Ignore/Split/Later, "always do this") → `POST /admin/expenses/import/commit`.
- `/admin/expenses/rules`: list/add/delete.
- `/admin/expenses/reports`: year picker; month × category, by con, by account,
  tax summary; CSV exports via `GET /admin/expenses/reports/export?kind=…&year=…`
  (expenses, tax summary, IRS mileage log).
- `GET /admin/expenses/receipts/[id]`: admin-only, `nosniff`, sandbox CSP,
  `private, no-store`.
- `/admin/mileage`: mobile-first trip form (miles or odometer, round trip,
  con), year list with values, missing-rate warning, IRS rate table, vehicle
  method setting.
- `/admin/cons`: list with cost/basis, create form, default-cost setting,
  "Find cons from sales" (proposals; name + confirm creates the con; proposals
  overlapping an existing con are marked).
- `/admin/cons/[id]`: edit, delete, con sheet (Mobile sales total/orders when
  Square answers, itemized expenses, mileage, con cost with floor/final/override
  basis). No commission columns.

## Task 5 — Gates + smoke

typecheck · test · canaries · `content:build` + unreachable-DB `next build` ·
`biome check` on changed files · dev-server smoke against local Postgres
(docker compose `postgres` + `db:migrate`).

## Commits

1. plan doc · 2. schema + migration · 3. pure helpers + tests · 4. queries +
schema tests · 5. pages/routes/nav · 6. fixes from gates.
