# Design — Cons, Expenses & Mileage, and 30%-of-Profit Commissions

Status: **APPROVED for build** · 2026-12-18 · owner: operator + Claude
Builds on: [2026-08-06-artist-commissions-payouts-design.md](2026-08-06-artist-commissions-payouts-design.md)

Three connected pieces for the admin site:

1. **Expenses & mileage.** Import bank and card statements, log mileage and
   cash spending, attach receipts, and report spending by month, con and
   category. It also produces a year-end tax summary.
2. **Cons and costs.** Each con gets its real cost (its expenses plus mileage),
   and each product type gets a cost per piece (materials, ink and machine
   wear).
3. **Commissions on profit.** From the cutover month, artists earn **30% of
   profit** instead of 20% of the sale. Con sales are worked out per con, and
   payouts stay monthly.

Each piece leads into the next. Expenses set con costs, con costs and piece
costs set profit, and profit sets commission.

---

## 1. Decisions already made

| # | Decision | Source |
|---|---|---|
| D1 | Artists earn **30% of profit**, starting at a cutover month (proposed **2027-01**). Earlier months stay on 20% of the sale and are never recalculated. | Owner, 2026-12-17 |
| D2 | Con sales are worked out **per con**. Payouts stay **monthly**, and a con's commission lands in the month the con **ends**. | Owner, 2026-12-16 |
| D3 | Every con costs at least **$2,000** (default, editable in settings), and each con can override its cost. | Owner, 2026-12-16 |
| D4 | If a con makes **no profit, no commission is paid** for it. | Owner, 2026-12-16 |
| D5 | Cost per piece = **materials** (blank, packaging) + **ink** + **machine charge**. Each part has its own start month. | Owner, 2026-12-17 |
| D6 | Printers: **acrylics** → Mimaki 7151 Mk II (UJF-7151 plus II), LUS-170 ink. **Prints** → Mimaki UCJV300-160, LUS-120 ink. | Owner, 2026-12-17 |
| D7 | **Online sales:** 30% × (price − cost per piece − card fee). No con cost applies. | Owner, 2026-12-17 |
| D8 | Expenses come from **statement files the owner uploads** (CSV, OFX/QFX) and from manual entries. Square has **no API** for Square Banking or expenses, and Zoho is not used for Animeniacs. | 2026-12-17/18 |

## 2. Resolved decisions (owner accepted these, 2026-12-18)

| # | Decision |
|---|---|
| R1 | **Materials at a con are charged per artist.** Each artist pays for their **own** pieces at their type's cost and their own share of card fees. Only the con cost is split by sales share. Acrylics cost more than prints, so this is fairer than pooling everything, and con totals come out the same. |
| R2 | **$2,000 is a floor until the costs are final.** A con's cost is the larger of the default and the expenses entered so far, until the owner ticks **Costs final**. After that, the actual total is used. |
| R3 | **Artists see totals, not itemized costs.** They see the con's sales, costs, materials, profit, their sales share and their pay. They never see itemized expenses or receipts. |
| R4 | **Product line-up** (owner, 2026-12-18). Only **acrylics** (7151) and **prints** (UCJV) are printed. **Decals and stickers are retired.** They are still recognized in old sales, but they get no cost rows. **Frames** (litboxes) are bought ready-made for **about $100 each**, so each frame sold has a $100 material cost and no ink or machine charge. Frame purchases are recorded as Materials expenses. |
| R5 | **Mobile sales outside any con** (pop-ups, one-offs) are calculated like online sales: piece cost + card fee, no con cost. They are flagged so the owner can create a con for them instead. |
| R6 | **Vehicle costs use the IRS mileage rate.** Gas charges are still recorded but left out of con costs and tax totals while mileage is in use. `vehicle.method` can switch to actual gas. Confirm the method with the accountant. |
| R7 | **Cutover month: 2027-01.** |

## 3. Expenses & mileage — `(admin)/admin/expenses`

### 3.1 Accounts
Each account is a source of money: Square Checking, a credit card, a personal
card used for the business, or cash. An account has a name, a type
(`bank | card | cash`), an optional last 4 digits, and a saved **CSV column
mapping** so later imports of the same bank's file need no setup.

### 3.2 Statement import
- **Formats:**
  - **CSV** from any bank. The first time, the owner maps the columns: date,
    description, and either one amount column or separate debit and credit
    columns. The mapping is saved on the account.
  - **OFX/QFX** (the "Quicken" download most banks offer) needs no mapping, and
    its transaction IDs make duplicate detection exact.
  - PDF statements are out of scope for v1, because parsing them is unreliable.
- **Preview before saving.** Every row shows the date, description, amount, a
  suggested category (from rules) and a suggested con. A con is suggested when
  the date falls between 2 days before the con starts and 1 day after it ends,
  which covers travel days. Rows already imported show as duplicates and are
  skipped.
- **Default actions:** money going out is suggested as an expense. Money coming
  in (Square deposits, transfers) defaults to **Ignore**. Each row can be set to
  **Expense**, **Ignore** (personal, transfer) or **Split** (one charge becomes
  several expenses, for example a store run that is part materials and part
  personal).
- **Rules:** "description contains `MARRIOTT` → Hotel". The owner creates a
  rule from any preview row with "always do this", and later imports apply it
  automatically. A rule can also mark matching rows as Ignore.
- Each import is recorded with the file name, row count, imported count and who
  uploaded it.

### 3.3 Manual expenses and receipts
Use these for cash, Venmo and anything not on a statement. Each expense has a
date, amount, vendor, category, optional con, optional account, a note, and an
optional **receipt** (photo or PDF).

Receipts are private. They are **stored in Postgres** (`bytea`): images are
resized to WebP no larger than 1600px, and PDFs are capped at 5 MB. They are
served by an admin-only route. They are not stored on the `uploads-data` volume
because everything there is public under `/images/uploads`, and using it would
mean a new volume and a Coolify change.

### 3.4 Categories
Categories are seeded and can be edited by the owner. Each has two flags:
**counts toward con cost** and **materials/ink purchase**.

| Category | Con cost? | Materials? |
|---|---|---|
| Booth / table fee | yes | |
| Hotel | yes | |
| Travel: flights, rental car, parking, tolls | yes | |
| Fuel | yes, but only when the mileage rate is off (R6) | |
| Food & per diem | yes | |
| Con supplies (displays, bags, signage) | yes | |
| Shipping & postage | | |
| Materials: blanks, packaging | | yes |
| Ink | | yes |
| Printer maintenance & parts | | yes |
| Equipment | | |
| Software & subscriptions | | |
| Other | | |

Materials, ink and printer purchases **never** count toward con cost. Those
costs reach profit through the cost per piece (section 4), so counting them in
both places would charge them twice.

### 3.5 Mileage log
- Each trip has a date, from, to, purpose, an optional con, and either the
  **miles** or the **odometer start and end**. A **round trip** tick box doubles
  the miles. Vehicle is optional.
- The page works well on a phone, so a trip can be logged from the parking lot.
- **IRS rate table:** cents per mile by year, entered each January. A trip's
  value is miles × the rate for that trip's year.
- A trip's value counts toward its con's cost.

### 3.6 Reports and exports
- Spending by **month × category**, **by con**, and **by account**.
- **Year-end tax summary:** totals by category, total mileage and its value,
  and a CSV export. The mileage log export has the columns the IRS expects:
  date, destination, purpose and miles.
- **Unreviewed imports:** the number of rows still waiting for a decision.

## 4. Cons and piece costs

### 4.1 Cons — `(admin)/admin/cons`
- Each con has a name, start date, end date, city, an optional **cost
  override**, a **Costs final** tick box and notes.
- **Find cons from sales:** groups past Mobile-location sale days into
  proposed cons. A new con starts after a gap of more than 2 days, and only
  groups with at least 10 orders count. The owner names and confirms them, which
  backfills the roughly 42 past cons.
- **Con sheet** (detail page):
  - sales: total, house, unattributed
  - pieces by type × cost per piece
  - card fees
  - con costs: itemized expenses plus mileage
  - profit
  - each artist's sales, share and pay
  - a **"Lost money: no commission"** banner when profit is $0 or less
- Mobile sales are matched to a con by **America/Chicago date**, between its
  start and end dates inclusive. This assumes one con at a time; overlapping
  con dates are refused when saving.

**Con cost** = `override ?? (costsFinal ? actual : max(defaultCost, actual))`

where `actual` = Σ expenses tagged to the con in con-cost categories + Σ the
value of mileage tagged to the con.

### 4.2 Product types (classification fix)
Today `commissionItemType()` reads only the variation name. Con listings such as
"MercDaArtist Prints" with the variation "Regular" therefore fall into `other`.

A new `productType(itemName, variationName)` checks both names:

| Words in the name | Product type |
|---|---|
| acrylic | `acrylic` |
| frame, litbox | `frame` |
| slap, sticker | `sticker` |
| decal, vinyl, vynil | `decal` |
| print | `print` |
| anything else | `other` |

It feeds the cost per piece, and the commission type buckets keep their current
mapping:

| Product types | Commission bucket |
|---|---|
| `acrylic` | `acrylic` |
| `print`, `decal`, `sticker` | `prints` |
| `frame`, `other` | `other` |

Decal and sticker are kept only so old listings are recognized. "Vinyl Decal
Prints" must still count as a decal, which is why decal is checked before
print. Both are retired (R4). If one sells after the cutover, it is flagged on
the con sheet and costed at $0 until the owner adds a cost.

The new classification applies **from the cutover month only**. If past months
were reclassified, the existing overrides on their `other` cells would be
counted twice.

### 4.3 Cost per piece — `(admin)/admin/costs`
- Each cost row has a product type, a part (`material | ink | machine`), an
  amount in cents and a start month (`YYYY-MM`). A month uses the newest row
  dated on or before it, the same rule as `rateForMonth`. Rows are never edited
  in place; a change is a new row with a new start month, so past months never
  change.
- **Starting rows (from 2027-01):** frame material **$100.00** per frame. Before
  P3 goes live, the owner enters the material, ink and machine costs for acrylic
  and print. Decal, sticker and other have no rows, so their piece cost is $0
  and those sales are flagged.
- **Machine charge calculator** (one per printer; the 7151 and the UCJV): purchase price, expected
  resale value, lifetime in years, yearly upkeep and pieces per year. Pieces per
  year is prefilled from the last 12 months of Square sales of that printer's
  product types. The formula is
  `(purchase − resale) ÷ (life × pieces/yr) + upkeep ÷ pieces/yr`.
  The calculator suggests a figure, and the owner saves it as a machine cost
  row. It is reviewed once or twice a year.
- **Reality check:** the last 12 months of materials, ink and printer spending
  from expenses ÷ pieces sold, shown beside the configured costs. This shows
  when the configured numbers have drifted.
- Printers are mapped to product types (D6 and R4). Ink usage
  from RasterLink can refine the ink cost later; see Non-goals.

### 4.4 Card fees
The actual Square fee comes from each order's tender `processingFeeMoney`. It
is split across the order's lines by their share of the net. When Square hasn't
reported a fee, fallback rates from settings are used: in-person 2.6% + 15¢ and
online 2.9% + 30¢. Check these against your Square account before using them.

## 5. Commission math (from the cutover month)

Money is integer cents. Net is a line's gross minus its discount, before tax.
Refunds stay out, as in v1. Each artist's 30% comes from their
`artist_commission_rates` history, and the profit basis is set by the
`profitBasisFrom` setting.

### 5.1 At a con (R1: per-artist materials)
For con *c* with total net sales *S*, con cost *C*, total piece cost *M* and
card fees *F*:

```
P = S − M − F − C                                  (con profit)
if P ≤ 0 → every artist earns 0 for this con       (D4)

for artist a (net sales Sa, own piece cost Ma, own fee share Fa):
  profit_a = Sa − Ma − Fa − C × (Sa / S)
  pay_a    = round(rate_a × max(0, profit_a))
```

- **Integer math.** Calculate in cents with the rate as basis points (30% =
  3000). The con-cost share is `round(C × Sa / S)`, and pay is
  `round(3000 × profit_a / 10000)`, rounding halves up. No floating-point
  money.
- `Fa` is the sum of the card-fee shares on the artist's lines (section 4.4).
- House and unattributed sales count in *S*, so they carry their share of *C*.
  Their share of profit is the shop's.
- An artist whose own profit is $0 or less earns $0, even when the con made
  money overall.

**Worked example** (also used as a test fixture):
- Sales *S* = $4,000.
- Con cost *C* = $2,300: hotel $900, booth $800, mileage $400, food $200.
- Piece cost *M* = $720: 40 acrylics × $9, plus 120 prints × $3.
- Card fees *F* = $110.
- Con profit *P* = 4,000 − 720 − 110 − 2,300 = **$870**, so commissions are
  paid.

Artist A had $1,500 of the sales (37.5%), from 30 acrylics and 20 prints:
- Own piece cost: 30 × $9 + 20 × $3 = **$330**
- Fee share: 37.5% × $110 = **$41.25**
- Con-cost share: 37.5% × $2,300 = **$862.50**
- Profit: 1,500 − 330 − 41.25 − 862.50 = **$266.25**
- Pay: 30% × $266.25 = **$79.88**

For comparison, a pooled split would pay $97.88, and today's terms (20% ×
$1,500) pay $300. If *C* were $3,300, *P* would be −$130 and every artist would
earn **$0**.

### 5.2 Online, and Mobile sales outside a con
For each artist and month:
`pay = round(rate × max(0, Σ (net − piece cost − fee share)))`.
No con cost applies.

### 5.3 Monthly rollup
- A con's pay goes into the month of its **end date**. Whether that month is on
  or after the cutover decides which basis the con uses.
- An artist's monthly amount = Σ their con pay that month + their online pay
  that month.
- For the existing monthly cells and overrides, each con amount is split across
  the artist's commission buckets by net share.
- Overrides, payouts and balances work as they do today.

## 6. Data model (Drizzle migration)

**New durable tables.** These hold operator input and are never wiped by a sync.

```
cons                 id, name, start_date (date), end_date (date), city,
                     cost_override_cents (int null), costs_final (bool),
                     notes, created_at, updated_at
                     CHECK end_date >= start_date
                     (no-overlap check runs when saving)
expense_accounts     id, name, kind ('bank'|'card'|'cash'), last4, csv_mapping (jsonb), active
statement_imports    id, account_id, filename, format ('csv'|'ofx'), row_count,
                     imported_count, uploaded_by, created_at
bank_transactions    id, account_id, import_id, posted_on (date), description,
                     amount_cents (signed), external_id (OFX FITID, null for CSV),
                     fingerprint, status ('unreviewed'|'expense'|'ignored'),
                     created_at
                     UNIQUE(account_id, fingerprint)
expense_categories   id, name, counts_con_cost (bool), is_materials (bool),
                     is_fuel (bool), sort, active
expenses             id, spent_on (date), amount_cents (>0), vendor, category_id,
                     con_id (null), account_id (null), transaction_id (null),
                     note, created_by, created_at, updated_at
expense_receipts     id, expense_id, mime, bytes (bytea), size, created_at
vendor_rules         id, match_text, category_id (null), action ('categorize'|'ignore'),
                     created_at
mileage_trips        id, trip_on (date), from_place, to_place, purpose,
                     miles (numeric 7,1), odometer_start, odometer_end,
                     round_trip (bool), vehicle, con_id (null), created_by, created_at
mileage_rates        year (int pk), cents_per_mile (numeric 6,2)
piece_costs          id, product_type, component ('material'|'ink'|'machine'),
                     cents, effective_from ('YYYY-MM'), note, created_at
                     UNIQUE(product_type, component, effective_from)
printers             id, name, purchase_cents, resale_cents, life_years,
                     upkeep_cents_per_year, pieces_per_year, product_types (text[])
```

The fingerprint is the OFX FITID when there is one. Otherwise it is a hash of
`posted_on | amount | normalized description`, which catches the same file
uploaded twice. If a statement has two identical same-day charges, they get an
occurrence index so neither is lost.

**Cache tables.** These are wiped and rebuilt by the commission sync.
- `commission_earnings` gets new columns:
  - `con_id` (null)
  - `basis` (`'sale'|'profit'`)
  - `pieces`
  - `materials_cents`
  - `fee_cents`
  - `con_cost_share_cents`
  - `profit_cents`

  Its key gains `con_id`.
- New table `con_results`: con_id, sales_cents, house_cents,
  unattributed_cents, pieces_by_type (jsonb), materials_cents, fee_cents,
  cost_cents, profit_cents, computed_at.

**Settings** (`site_settings`, jsonb):
- `commissions.profitBasisFrom` = `'2027-01'`
- `cons.defaultCostCents` = `200000`
- `fees.fallback` = `{ inPerson: {pct, fixedCents}, online: {...} }`
- `vehicle.method` = `'mileage'|'actual'`

**Switching to 30%:** a one-time admin action on the Commissions page adds a
0.30 rate row from `2027-01` for every payable artist. It shows a preview before
it writes anything. A migration can't do this safely, because artists may change
before it runs.

## 7. Engine changes

- **Sweep** (`sweep.ts`): also return line detail for months on or after the
  cutover:
  - order id
  - closed-at date in America/Chicago
  - location
  - artist category
  - `productType`
  - quantity
  - net
  - fee share

  Pre-cutover months keep the current aggregate path unchanged.
- **Pure helpers** (new `src/lib/commissions/profit.ts`, no I/O):
  - `conForDate`
  - `conCost`
  - `pieceCostForMonth`
  - `conProfit`
  - `artistConPay`
  - `onlinePay`
  - `splitAcrossBuckets`

  Expense helpers go in `src/lib/expenses/`:
  - `parseCsv(mapping)`
  - `parseOfx`
  - `fingerprint`
  - `applyRules`
  - `suggestCon`
  - `mileageValue`
- **Sync** (`sync.ts`):
  1. Load cons, piece costs, settings and expenses/mileage for con costs.
  2. Build `con_results`.
  3. Write profit-basis rows for cutover months and sale-basis rows for earlier
     months.

  It still wipes and rebuilds the cache and never touches durable tables.
- DB access goes through `src/lib/db/queries/{cons,expenses,mileage,piece-costs}.ts`,
  each with Zod input schemas. Money-moving and import actions re-check admin
  themselves.

## 8. Screens

| Route | Who | What |
|---|---|---|
| `/admin/expenses` | admin | List and filter expenses; add one manually; unreviewed count |
| `/admin/expenses/import` | admin | Pick an account → upload → map columns (first time) → preview → save |
| `/admin/expenses/rules` | admin | Vendor rules |
| `/admin/expenses/reports` | admin | By month, con and category; tax summary; CSV exports |
| `/admin/mileage` | admin | Trip log (mobile-first), IRS rates |
| `/admin/cons`, `/admin/cons/[id]` | admin | Con list, find-from-sales, con sheet |
| `/admin/costs` | admin | Cost per piece with history, printer calculator, reality check, fee fallbacks |
| `/admin/commissions` | admin | As today, plus each con in the month with a link to its sheet, and the 30% switch action |
| `/account/earnings` | artist | As today, plus a card per con: con totals, their share, their pay (R3) |

All pages use the Street Gallery theme. `(admin)` and `(account)` stay
`force-dynamic`.

## 9. Phasing

- **P1: Expenses, mileage and cons.** Accounts, CSV/OFX import with mapping,
  preview, rules and split; manual expenses with receipts; mileage and IRS
  rates; categories; reports and exports; Cons CRUD, find-from-sales, and con
  cost (the sheet without the commission columns). *Useful on its own right
  away, and it backfills the real cost of past cons.*
- **P2: Costs.** Piece costs with history, the printer calculator, fee
  fallbacks, the `productType` classification (from the cutover), and the
  reality check.
- **P3: Profit-basis commissions.** Engine and helpers, `con_results`, the
  settings, the 30% switch, the commission columns on the con sheet, and the
  artist earnings cards. The worked example becomes a test.

**Timing:** January 2027 cons are paid in early February, so **P3 must be live
before the first January payout**. Payouts for earlier months are unaffected at
every step.

## 10. Non-goals for v1

- Automatic bank sync (Plaid etc.): it costs money and needs account approval.
- A Square Banking or expense API: Square doesn't offer one.
- Parsing PDF statements, or reading receipts with OCR.
- Receipts by email: forwarding to an Animeniacs mailbox and creating expenses
  automatically is a later phase.
- A RasterLink print monitor on the print PC. It would refine ink per piece
  later, needs SSH access and is a separate project.
- Clawing back commission on refunds (unchanged from v1).
- Full accounting: double-entry bookkeeping, filing taxes, invoices.
- Expense logging by artists or staff who aren't admins.

## 11. Constraints

- No new **build-time** env vars. Everything new is DB rows or settings.
- `(admin)` and `(account)` keep `export const dynamic = 'force-dynamic'`. Admin
  gating and per-action admin re-checks stay as they are.
- Local and test runs stay on **sandbox** Square. The engine is tested on pure
  helpers with fixtures, not live Square.
- Order `status` semantics are untouched.
- One Drizzle migration per phase. The gate suite passes before each deploy:
  typecheck, tests, canaries and the unreachable-DB build. Deploy only through
  `./scripts/deploy.sh`.
- Uploaded statements and receipts are untrusted input. Parse them with size
  limits (statements up to 5 MB, receipts as in 3.3). Never run or render their
  content as HTML. Store only the parsed rows; the statement file itself is not
  kept.

## 12. Tests

- **Pure unit tests:**
  - `productType` table
  - `pieceCostForMonth` (start-month rules)
  - `conForDate` (edges, Chicago timezone, no-con dates)
  - `conCost` (override, floor, final)
  - `conProfit` and `artistConPay`, using the worked example (Artist A =
    $79.88), a losing con ($0 for all), and an artist with negative own profit
    on a profitable con ($0)
  - `onlinePay`
  - rounding: the sum of the pay amounts stays within a cent per artist
- **Import:**
  - CSV with one amount column and with debit/credit columns, using the saved
    mapping
  - OFX and QFX samples
  - duplicate-file re-import → 0 new rows
  - two identical same-day charges → both kept
  - rule application
  - split rows sum to the original amount
- **Sync:**
  - pre-cutover months come out identical to today's output (regression
    fixture)
  - a con spanning month-end lands in its end month
- **Queries:** Zod schemas reject bad input; the DB client is mocked, as in
  existing tests.
