import { sql } from 'drizzle-orm'
import {
  boolean,
  check,
  customType,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
  unique,
  uuid
} from 'drizzle-orm/pg-core'

export const siteSettings = pgTable('site_settings', {
  key: text('key').primaryKey(),
  value: jsonb('value').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  updatedBy: text('updated_by')
})

export type SiteSetting = typeof siteSettings.$inferSelect
export type NewSiteSetting = typeof siteSettings.$inferInsert

export const eventLogos = pgTable(
  'event_logos',
  {
    hashtag: text('hashtag').primaryKey(), // e.g. "anime-expo" (no leading #)
    imageUrl: text('image_url').notNull(),
    // TS-side enum is a type hint only; Drizzle does NOT emit CHECK from it.
    // We add an explicit check() below to match spec §11 SQL.
    source: text('source', { enum: ['scraped', 'manual_upload', 'manual_override'] }).notNull(),
    sourceEventUrl: text('source_event_url'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    updatedBy: text('updated_by')
  },
  (table) => ({
    sourceValid: check(
      'event_logos_source_valid',
      sql`${table.source} IN ('scraped', 'manual_upload', 'manual_override')`
    )
  })
)

export type EventLogo = typeof eventLogos.$inferSelect
export type NewEventLogo = typeof eventLogos.$inferInsert

export const smsRecipients = pgTable('sms_recipients', {
  id: serial('id').primaryKey(),
  phone: text('phone').notNull().unique(), // E.164 format
  label: text('label'), // "Owner", "Manager", etc.
  enabled: boolean('enabled').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
})

export type SmsRecipient = typeof smsRecipients.$inferSelect
export type NewSmsRecipient = typeof smsRecipients.$inferInsert

export const wishlists = pgTable(
  'wishlists',
  {
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }), // Phase 15: FK → user.id
    productId: text('product_id').notNull(), // Square catalog item ID
    addedAt: timestamp('added_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => ({
    pk: primaryKey({ columns: [table.userId, table.productId] })
  })
)

export type WishlistEntry = typeof wishlists.$inferSelect
export type NewWishlistEntry = typeof wishlists.$inferInsert

export const reviews = pgTable(
  'reviews',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    productId: text('product_id').notNull(), // Square catalog item ID
    // Phase 15: FK → user.id (set null on delete); nullable for guest/imported reviews
    userId: text('user_id').references(() => user.id, { onDelete: 'set null' }),
    orderId: text('order_id'), // Square order ID; used to verify purchase
    rating: integer('rating').notNull(),
    title: text('title'),
    body: text('body').notNull(),
    authorName: text('author_name'), // denormalized reviewer display name captured at submit
    photoUrls: text('photo_urls').array().notNull().default(sql`'{}'::text[]`),
    isPublished: boolean('is_published').notNull().default(false),
    isVerifiedPurchase: boolean('is_verified_purchase').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => ({
    ratingRange: check('reviews_rating_range', sql`${table.rating} BETWEEN 1 AND 5`),
    uniqueUserProduct: unique('reviews_user_product_unique').on(table.userId, table.productId)
  })
)

export type Review = typeof reviews.$inferSelect
export type NewReview = typeof reviews.$inferInsert

export const abandonedCarts = pgTable(
  'abandoned_carts',
  {
    cartId: text('cart_id').primaryKey(), // UUID we generate at /api/checkout
    squareOrderId: text('square_order_id'), // populated once Square assigns an order ID
    buyerEmail: text('buyer_email'), // nullable; only known if buyer typed it
    // Phase 11 attribution bridge: the webhook is server-to-server (no auth
    // session), so it reads the buyer's identity from this row to attribute orders.
    // Phase 15: FK → user.id (set null on delete); null for guests
    buyerUserId: text('buyer_user_id').references(() => user.id, { onDelete: 'set null' }),
    squareCustomerId: text('square_customer_id'), // Square customer attributed at checkout
    cartSnapshot: jsonb('cart_snapshot').notNull(), // line items for the reminder email
    // TS enum is a type hint only; Drizzle does not emit CHECK from it.
    status: text('status', {
      enum: ['pending', 'in_checkout', 'completed', 'abandoned']
    })
      .notNull()
      .default('pending'),
    reminderSentAt: timestamp('reminder_sent_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => ({
    statusValid: check(
      'abandoned_carts_status_valid',
      sql`${table.status} IN ('pending', 'in_checkout', 'completed', 'abandoned')`
    )
  })
)

export type AbandonedCart = typeof abandonedCarts.$inferSelect
export type NewAbandonedCart = typeof abandonedCarts.$inferInsert

/**
 * Shippo dynamic-shipping snapshot persisted on a recorded order: the address we
 * collected on-site + the carrier rate the buyer picked. The fulfillment team
 * buys that exact label (by `shipmentId`/`rateId`) in Shippo later. `fallbackUsed`
 * means the flat fallback fee was charged (live rate missing/expired/outage).
 */
export interface OrderShippingAddress {
  firstName: string
  lastName: string
  line1: string
  line2?: string
  city: string
  state?: string
  zip: string
  country: string
  phone?: string
  email?: string
}
export interface OrderShippingSelection {
  rateId: string
  shipmentId: string
  carrier: string
  service: string
  amountCents: number
}
export interface OrderShipping {
  address: OrderShippingAddress
  selection: OrderShippingSelection | null
  fallbackUsed: boolean
}

// Phase 11: durable read model of completed orders. Square stays the system of
// record for money; this table powers the customer-facing /account order history.
export const orders = pgTable(
  'orders',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    squareOrderId: text('square_order_id').notNull().unique(), // idempotency key for upsert
    squarePaymentId: text('square_payment_id'),
    // Phase 15: FK → user.id (set null on delete); null for guest orders
    userId: text('user_id').references(() => user.id, { onDelete: 'set null' }),
    buyerEmail: text('buyer_email'), // display/fallback
    squareCustomerId: text('square_customer_id'), // mirror of the Square order customer
    // TS enum is a type hint only; explicit CHECK below enforces at DB level.
    status: text('status', { enum: ['completed', 'refunded', 'partially_refunded'] })
      .notNull()
      .default('completed'),
    totalCents: integer('total_cents').notNull(),
    currency: text('currency').notNull().default('USD'),
    lineItems: jsonb('line_items').notNull(), // [{ name, quantity, unitPriceCents, totalCents, catalogObjectId?, variationName? }]
    // Phase 13: raw Square fulfillment state (PROPOSED|RESERVED|PREPARED|COMPLETED|
    // CANCELED|FAILED); null when the order has no fulfillment.
    fulfillmentState: text('fulfillment_state'),
    // Phase 13: cumulative refunded amount in cents (server-computed from the
    // authoritative Square order on refund webhooks). Powers "Refunded $X of $Y".
    refundedCents: integer('refunded_cents').notNull().default(0),
    placedAt: timestamp('placed_at', { withTimezone: true }),
    raw: jsonb('raw'), // full Square order snapshot (audit/debug)
    // Shippo dynamic shipping: captured ship-to + the chosen carrier rate. Null
    // for orders placed before this feature / via other paths.
    shipping: jsonb('shipping').$type<OrderShipping>(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => ({
    statusValid: check(
      'orders_status_valid',
      sql`${table.status} IN ('completed', 'refunded', 'partially_refunded')`
    ),
    userIdIdx: index('orders_user_id_idx').on(table.userId)
  })
)

export type Order = typeof orders.$inferSelect
export type NewOrder = typeof orders.$inferInsert

export const productCache = pgTable('product_cache', {
  catalogItemId: text('catalog_item_id').primaryKey(), // Square catalog item ID
  data: jsonb('data').notNull(), // denormalized: name, price, image URLs, custom attrs
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
})

export type ProductCacheEntry = typeof productCache.$inferSelect
export type NewProductCacheEntry = typeof productCache.$inferInsert

export const orderLog = pgTable(
  'order_log',
  {
    id: serial('id').primaryKey(),
    squareOrderId: text('square_order_id').notNull(),
    eventType: text('event_type').notNull(), // e.g. "order.created", "payment.created"
    /** Square event_id from the webhook payload. Used for idempotency
     *  in the webhook handler — duplicate events get logged but skip
     *  notification fanout. Nullable so backfilled rows (none yet) and
     *  any future non-webhook log writes don't violate. */
    eventId: text('event_id'),
    payload: jsonb('payload').notNull(), // raw webhook body
    receivedAt: timestamp('received_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => ({
    eventIdIdx: index('order_log_event_id_idx').on(table.eventId)
  })
)

export type OrderLogEntry = typeof orderLog.$inferSelect
export type NewOrderLogEntry = typeof orderLog.$inferInsert

export const artists = pgTable(
  'artists',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    slug: text('slug').notNull().unique(),
    displayName: text('display_name').notNull(),
    squareCategoryId: text('square_category_id').notNull(),
    // TS-side enum is a type hint only; Drizzle does NOT emit CHECK from it.
    // Explicit check below enforces at DB level (matches Phase 2 convention).
    status: text('status', { enum: ['active', 'inactive'] })
      .notNull()
      .default('active'),
    avatarUrl: text('avatar_url'),
    bio: text('bio'),
    instagram: text('instagram'),
    twitter: text('twitter'),
    facebook: text('facebook'),
    youtube: text('youtube'),
    tiktok: text('tiktok'),
    website: text('website'),
    commissionRate: numeric('commission_rate', { precision: 5, scale: 4 })
      .notNull()
      .default('0.2000'),
    // House/non-payable accounts (e.g. "Animeniacs Studios") stay `false`: their
    // commission is still COMPUTED and shown, but excluded from amounts owed.
    payable: boolean('payable').notNull().default(true),
    // Login email that links a signed-in user to this artist for the self-serve
    // earnings page. Match is case-insensitive; nullable (unset until linked).
    // Distinct from paymentEmail (which may be a Venmo/CashApp handle).
    accountEmail: text('account_email'),
    paymentMethod: text('payment_method'),
    paymentEmail: text('payment_email'),
    notes: text('notes'),
    // DAN-140: set when the ARTIST changes payout details; cleared by an admin
    // ("Mark reviewed"). Never blocks payouts, it's only a flag.
    paymentReviewPendingAt: timestamp('payment_review_pending_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => ({
    statusValid: check('artists_status_valid', sql`${table.status} IN ('active', 'inactive')`)
  })
)

export type Artist = typeof artists.$inferSelect
export type NewArtist = typeof artists.$inferInsert

// ---------------------------------------------------------------------------
// Artist commissions & payouts (design: 2026-08-06-artist-commissions-payouts).
// `commission_earnings` is a MATERIALIZED cache recomputed from production Square
// (both locations, all history) by the sync job — safe to wipe+rebuild per period.
// `commission_overrides` and `artist_payouts` are DURABLE operator inputs the
// sync must NEVER overwrite. Money is integer cents. `item_type`: acrylic|prints|
// other. `location`: online|mobile. A null `artist_id` = unattributed/custom sale.
// ---------------------------------------------------------------------------
export const commissionEarnings = pgTable(
  'commission_earnings',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    artistId: uuid('artist_id').references(() => artists.id, { onDelete: 'set null' }),
    yearMonth: text('year_month').notNull(), // 'YYYY-MM' in America/Chicago
    itemType: text('item_type').notNull(),
    location: text('location').notNull(),
    grossCents: integer('gross_cents').notNull().default(0),
    discountCents: integer('discount_cents').notNull().default(0),
    refundCents: integer('refund_cents').notNull().default(0),
    netCents: integer('net_cents').notNull().default(0),
    commissionCents: integer('commission_cents').notNull().default(0),
    // Rate applied to this row (from artist_commission_rates); null on rows written pre-DAN-122.
    rate: numeric('rate', { precision: 5, scale: 4 }),
    orderCount: integer('order_count').notNull().default(0),
    computedAt: timestamp('computed_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => ({
    itemTypeValid: check(
      'commission_earnings_item_type_valid',
      sql`${table.itemType} IN ('acrylic', 'prints', 'other')`
    ),
    locationValid: check(
      'commission_earnings_location_valid',
      sql`${table.location} IN ('online', 'mobile')`
    ),
    artistMonthIdx: index('commission_earnings_artist_month_idx').on(
      table.artistId,
      table.yearMonth
    ),
    monthIdx: index('commission_earnings_month_idx').on(table.yearMonth)
  })
)

// Rate history (DAN-122): the rate for a month is the latest row with
// effective_from <= 'YYYY-MM'. `artists.commission_rate` mirrors the current month's rate.
export const artistCommissionRates = pgTable(
  'artist_commission_rates',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    artistId: uuid('artist_id')
      .notNull()
      .references(() => artists.id, { onDelete: 'cascade' }),
    rate: numeric('rate', { precision: 5, scale: 4 }).notNull(),
    effectiveFrom: text('effective_from').notNull(), // 'YYYY-MM'
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => ({
    uniqueFrom: unique('artist_commission_rates_artist_from_unique').on(
      table.artistId,
      table.effectiveFrom
    )
  })
)

// DAN-140: append-only audit log of artist profile changes (artist + admin).
// No update/delete query exists by design.
export const artistProfileChanges = pgTable(
  'artist_profile_changes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    artistId: uuid('artist_id')
      .notNull()
      .references(() => artists.id, { onDelete: 'cascade' }),
    field: text('field').notNull(),
    oldValue: text('old_value'),
    newValue: text('new_value'),
    changedByUserId: text('changed_by_user_id'),
    changedByEmail: text('changed_by_email'),
    source: text('source', { enum: ['artist', 'admin'] }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => ({
    byArtist: index('artist_profile_changes_artist_idx').on(table.artistId, table.createdAt),
    sourceValid: check(
      'artist_profile_changes_source_valid',
      sql`${table.source} IN ('artist', 'admin')`
    )
  })
)

export type ArtistProfileChange = typeof artistProfileChanges.$inferSelect

export type ArtistCommissionRate = typeof artistCommissionRates.$inferSelect

export const commissionOverrides = pgTable(
  'commission_overrides',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    artistId: uuid('artist_id')
      .notNull()
      .references(() => artists.id, { onDelete: 'cascade' }),
    yearMonth: text('year_month').notNull(),
    itemType: text('item_type').notNull(),
    // Replaces the computed commission for this artist/month/type when present.
    overrideCommissionCents: integer('override_commission_cents').notNull(),
    note: text('note'),
    createdBy: text('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => ({
    itemTypeValid: check(
      'commission_overrides_item_type_valid',
      sql`${table.itemType} IN ('acrylic', 'prints', 'other')`
    ),
    uniqueCell: unique('commission_overrides_cell_unique').on(
      table.artistId,
      table.yearMonth,
      table.itemType
    )
  })
)

export const artistPayouts = pgTable(
  'artist_payouts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    artistId: uuid('artist_id')
      .notNull()
      .references(() => artists.id, { onDelete: 'cascade' }),
    amountCents: integer('amount_cents').notNull(), // > 0; advances tracked via balance going negative
    paidAt: timestamp('paid_at', { withTimezone: true }).notNull().defaultNow(),
    method: text('method'),
    note: text('note'),
    createdBy: text('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => ({
    artistIdx: index('artist_payouts_artist_idx').on(table.artistId)
  })
)

export type CommissionEarning = typeof commissionEarnings.$inferSelect
export type NewCommissionEarning = typeof commissionEarnings.$inferInsert
export type CommissionOverride = typeof commissionOverrides.$inferSelect
export type ArtistPayout = typeof artistPayouts.$inferSelect
export type NewArtistPayout = typeof artistPayouts.$inferInsert

// ---------------------------------------------------------------------------
// Phase 15: better-auth (email + password). These four tables are the canonical
// better-auth 1.x schema (`user`/`session`/`account`/`verification`). Drizzle
// property names are camelCase to match better-auth's field names; the adapter
// maps them to the snake_case DB columns. `user` carries two additionalFields:
// `squareCustomerId` (Square mapping, was the dropped `customer_link`) and
// `role` (admin gating). DB-managed by better-auth — do not write directly
// except via the auth API or the `grant-admin` script.
// ---------------------------------------------------------------------------
export const user = pgTable('user', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  emailVerified: boolean('email_verified').notNull().default(false),
  image: text('image'),
  // additionalFields (better-auth `user.additionalFields`):
  squareCustomerId: text('square_customer_id'),
  role: text('role').notNull().default('user'),
  // better-auth `admin` plugin ban fields (DAN-114). Enforced at session creation.
  banned: boolean('banned').notNull().default(false),
  banReason: text('ban_reason'),
  banExpires: timestamp('ban_expires', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
})

export type User = typeof user.$inferSelect
export type NewUser = typeof user.$inferInsert

export const session = pgTable('session', {
  id: text('id').primaryKey(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  token: text('token').notNull().unique(),
  ipAddress: text('ip_address'),
  userAgent: text('user_agent'),
  impersonatedBy: text('impersonated_by'), // admin plugin schema; unused (impersonation disabled)
  userId: text('user_id')
    .notNull()
    .references(() => user.id, { onDelete: 'cascade' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
})

export type Session = typeof session.$inferSelect
export type NewSession = typeof session.$inferInsert

export const account = pgTable('account', {
  id: text('id').primaryKey(),
  accountId: text('account_id').notNull(),
  providerId: text('provider_id').notNull(),
  userId: text('user_id')
    .notNull()
    .references(() => user.id, { onDelete: 'cascade' }),
  accessToken: text('access_token'),
  refreshToken: text('refresh_token'),
  idToken: text('id_token'),
  accessTokenExpiresAt: timestamp('access_token_expires_at', { withTimezone: true }),
  refreshTokenExpiresAt: timestamp('refresh_token_expires_at', { withTimezone: true }),
  scope: text('scope'),
  password: text('password'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
})

export type Account = typeof account.$inferSelect
export type NewAccount = typeof account.$inferInsert

export const verification = pgTable('verification', {
  id: text('id').primaryKey(),
  identifier: text('identifier').notNull(),
  value: text('value').notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
})

export type Verification = typeof verification.$inferSelect
export type NewVerification = typeof verification.$inferInsert

/** The shape stored in `saved_addresses.address` (jsonb). */
export interface SavedAddressDetails {
  firstName: string
  lastName: string
  line1: string
  line2?: string
  city: string
  state: string
  zip: string
  phone?: string
}

// Phase 15: multiple labeled shipping addresses per user (replaces Phase 11's
// single address-on-the-Square-customer). One default per user is enforced in
// the query layer (saveAddress unsets the others in a transaction).
export const savedAddresses = pgTable(
  'saved_addresses',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    label: text('label').notNull(),
    address: jsonb('address').$type<SavedAddressDetails>().notNull(),
    isDefault: boolean('is_default').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => ({
    userIdIdx: index('saved_addresses_user_id_idx').on(table.userId)
  })
)

export type SavedAddress = typeof savedAddresses.$inferSelect
export type NewSavedAddress = typeof savedAddresses.$inferInsert

export const ipNicknames = pgTable('ip_nicknames', {
  id: uuid('id').primaryKey().defaultRandom(),
  squareCategoryId: text('square_category_id').notNull().unique(),
  slug: text('slug').notNull().unique(),
  nickname: text('nickname').notNull(),
  description: text('description'),
  // Nullable in Phase 5; no UI populates this column. Future phases add upload UI.
  coverImageUrl: text('cover_image_url'),
  isPublic: boolean('is_public').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
})

export type IpNickname = typeof ipNicknames.$inferSelect
export type NewIpNickname = typeof ipNicknames.$inferInsert

// ---------------------------------------------------------------------------
// P1 — Expenses, mileage & cons (design: 2026-12-18-con-profit-commissions-
// expenses). DURABLE operator input: never wiped by the commission sync. Money is
// integer cents (bank amounts are SIGNED: outflow < 0). Dates are calendar
// `date`s (mode 'string' → 'YYYY-MM-DD'), America/Chicago by convention.
// ---------------------------------------------------------------------------

/** Postgres `bytea` ↔ Node Buffer (receipts). Drizzle 0.36 has no built-in. */
const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType() {
    return 'bytea'
  }
})

export const cons = pgTable(
  'cons',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: text('name').notNull(),
    startDate: date('start_date', { mode: 'string' }).notNull(),
    endDate: date('end_date', { mode: 'string' }).notNull(),
    city: text('city'),
    // Replaces the computed con cost entirely when set (spec §4.1).
    costOverrideCents: integer('cost_override_cents'),
    // Until ticked, cost = max(default, actual); after, cost = actual (R2).
    costsFinal: boolean('costs_final').notNull().default(false),
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => ({
    datesValid: check('cons_dates_valid', sql`${table.endDate} >= ${table.startDate}`),
    overrideValid: check(
      'cons_cost_override_valid',
      sql`${table.costOverrideCents} IS NULL OR ${table.costOverrideCents} >= 0`
    ),
    startIdx: index('cons_start_idx').on(table.startDate)
  })
)

export type Con = typeof cons.$inferSelect
export type NewCon = typeof cons.$inferInsert

/** Saved CSV column mapping for an account (spec §3.1/§3.2). */
export interface CsvMapping {
  date: string
  description: string
  /** One signed amount column … */
  amount?: string
  /** … or separate debit (money out) and credit (money in) columns. */
  debit?: string
  credit?: string
  dateFormat: 'auto' | 'mdy' | 'dmy' | 'ymd'
  /** Some card exports list charges as POSITIVE; flip the sign on import. */
  invertAmount: boolean
}

export const expenseAccounts = pgTable(
  'expense_accounts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: text('name').notNull(),
    kind: text('kind', { enum: ['bank', 'card', 'cash'] }).notNull(),
    last4: text('last4'),
    csvMapping: jsonb('csv_mapping').$type<CsvMapping>(),
    active: boolean('active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => ({
    kindValid: check('expense_accounts_kind_valid', sql`${table.kind} IN ('bank', 'card', 'cash')`)
  })
)

export type ExpenseAccount = typeof expenseAccounts.$inferSelect

export const statementImports = pgTable(
  'statement_imports',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    accountId: uuid('account_id')
      .notNull()
      .references(() => expenseAccounts.id, { onDelete: 'cascade' }),
    filename: text('filename').notNull(),
    format: text('format', { enum: ['csv', 'ofx'] }).notNull(),
    rowCount: integer('row_count').notNull().default(0),
    importedCount: integer('imported_count').notNull().default(0),
    uploadedBy: text('uploaded_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => ({
    formatValid: check('statement_imports_format_valid', sql`${table.format} IN ('csv', 'ofx')`)
  })
)

export type StatementImport = typeof statementImports.$inferSelect

export const bankTransactions = pgTable(
  'bank_transactions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    accountId: uuid('account_id')
      .notNull()
      .references(() => expenseAccounts.id, { onDelete: 'cascade' }),
    importId: uuid('import_id').references(() => statementImports.id, { onDelete: 'set null' }),
    postedOn: date('posted_on', { mode: 'string' }).notNull(),
    description: text('description').notNull(),
    amountCents: integer('amount_cents').notNull(), // signed: outflow < 0
    externalId: text('external_id'), // OFX FITID; null for CSV
    fingerprint: text('fingerprint').notNull(),
    status: text('status', { enum: ['unreviewed', 'expense', 'ignored'] })
      .notNull()
      .default('unreviewed'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => ({
    statusValid: check(
      'bank_transactions_status_valid',
      sql`${table.status} IN ('unreviewed', 'expense', 'ignored')`
    ),
    uniquePrint: unique('bank_transactions_account_fingerprint_unique').on(
      table.accountId,
      table.fingerprint
    ),
    statusIdx: index('bank_transactions_status_idx').on(table.status)
  })
)

export type BankTransaction = typeof bankTransactions.$inferSelect

export const expenseCategories = pgTable('expense_categories', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull().unique(),
  countsConCost: boolean('counts_con_cost').notNull().default(false),
  isMaterials: boolean('is_materials').notNull().default(false),
  // Fuel counts toward con cost only while vehicle.method = 'actual' (R6).
  isFuel: boolean('is_fuel').notNull().default(false),
  sort: integer('sort').notNull().default(0),
  active: boolean('active').notNull().default(true)
})

export type ExpenseCategory = typeof expenseCategories.$inferSelect

export const expenses = pgTable(
  'expenses',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    spentOn: date('spent_on', { mode: 'string' }).notNull(),
    amountCents: integer('amount_cents').notNull(),
    vendor: text('vendor').notNull(),
    categoryId: uuid('category_id')
      .notNull()
      .references(() => expenseCategories.id, { onDelete: 'restrict' }),
    conId: uuid('con_id').references(() => cons.id, { onDelete: 'set null' }),
    accountId: uuid('account_id').references(() => expenseAccounts.id, { onDelete: 'set null' }),
    // Set when created from a statement row; several expenses = a split.
    transactionId: uuid('transaction_id').references(() => bankTransactions.id, {
      onDelete: 'set null'
    }),
    note: text('note'),
    createdBy: text('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => ({
    amountPositive: check('expenses_amount_positive', sql`${table.amountCents} > 0`),
    spentIdx: index('expenses_spent_on_idx').on(table.spentOn),
    conIdx: index('expenses_con_idx').on(table.conId),
    txnIdx: index('expenses_transaction_idx').on(table.transactionId)
  })
)

export type Expense = typeof expenses.$inferSelect
export type NewExpense = typeof expenses.$inferInsert

// Private receipts live in Postgres, NOT the public uploads volume (spec §3.3).
export const expenseReceipts = pgTable(
  'expense_receipts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    expenseId: uuid('expense_id')
      .notNull()
      .references(() => expenses.id, { onDelete: 'cascade' }),
    mime: text('mime').notNull(),
    bytes: bytea('bytes').notNull(),
    size: integer('size').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => ({
    expenseIdx: index('expense_receipts_expense_idx').on(table.expenseId)
  })
)

export const vendorRules = pgTable(
  'vendor_rules',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    matchText: text('match_text').notNull(),
    categoryId: uuid('category_id').references(() => expenseCategories.id, {
      onDelete: 'cascade'
    }),
    action: text('action', { enum: ['categorize', 'ignore'] }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => ({
    actionValid: check(
      'vendor_rules_action_valid',
      sql`${table.action} IN ('categorize', 'ignore')`
    ),
    categorizeNeedsCategory: check(
      'vendor_rules_category_required',
      sql`${table.action} = 'ignore' OR ${table.categoryId} IS NOT NULL`
    )
  })
)

export type VendorRule = typeof vendorRules.$inferSelect

export const mileageTrips = pgTable(
  'mileage_trips',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tripOn: date('trip_on', { mode: 'string' }).notNull(),
    fromPlace: text('from_place').notNull(),
    toPlace: text('to_place').notNull(),
    purpose: text('purpose').notNull(),
    // Total business miles for the trip (round trip already doubled).
    miles: numeric('miles', { precision: 7, scale: 1 }).notNull(),
    odometerStart: numeric('odometer_start', { precision: 9, scale: 1 }),
    odometerEnd: numeric('odometer_end', { precision: 9, scale: 1 }),
    roundTrip: boolean('round_trip').notNull().default(false),
    vehicle: text('vehicle'),
    conId: uuid('con_id').references(() => cons.id, { onDelete: 'set null' }),
    createdBy: text('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => ({
    milesPositive: check('mileage_trips_miles_positive', sql`${table.miles} > 0`),
    tripIdx: index('mileage_trips_trip_on_idx').on(table.tripOn),
    conIdx: index('mileage_trips_con_idx').on(table.conId)
  })
)

export type MileageTrip = typeof mileageTrips.$inferSelect

// IRS standard mileage rate, entered each January. Never hardcoded.
export const mileageRates = pgTable(
  'mileage_rates',
  {
    year: integer('year').primaryKey(),
    centsPerMile: numeric('cents_per_mile', { precision: 6, scale: 2 }).notNull()
  },
  (table) => ({
    rateValid: check('mileage_rates_positive', sql`${table.centsPerMile} > 0`)
  })
)

export type MileageRate = typeof mileageRates.$inferSelect
