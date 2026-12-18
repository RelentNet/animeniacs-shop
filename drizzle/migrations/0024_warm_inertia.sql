CREATE TABLE IF NOT EXISTS "bank_transactions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"account_id" uuid NOT NULL,
	"import_id" uuid,
	"posted_on" date NOT NULL,
	"description" text NOT NULL,
	"amount_cents" integer NOT NULL,
	"external_id" text,
	"fingerprint" text NOT NULL,
	"status" text DEFAULT 'unreviewed' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "bank_transactions_account_fingerprint_unique" UNIQUE("account_id","fingerprint"),
	CONSTRAINT "bank_transactions_status_valid" CHECK ("bank_transactions"."status" IN ('unreviewed', 'expense', 'ignored'))
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "cons" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"start_date" date NOT NULL,
	"end_date" date NOT NULL,
	"city" text,
	"cost_override_cents" integer,
	"costs_final" boolean DEFAULT false NOT NULL,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cons_dates_valid" CHECK ("cons"."end_date" >= "cons"."start_date"),
	CONSTRAINT "cons_cost_override_valid" CHECK ("cons"."cost_override_cents" IS NULL OR "cons"."cost_override_cents" >= 0)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "expense_accounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"kind" text NOT NULL,
	"last4" text,
	"csv_mapping" jsonb,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "expense_accounts_kind_valid" CHECK ("expense_accounts"."kind" IN ('bank', 'card', 'cash'))
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "expense_categories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"counts_con_cost" boolean DEFAULT false NOT NULL,
	"is_materials" boolean DEFAULT false NOT NULL,
	"is_fuel" boolean DEFAULT false NOT NULL,
	"sort" integer DEFAULT 0 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	CONSTRAINT "expense_categories_name_unique" UNIQUE("name")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "expense_receipts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"expense_id" uuid NOT NULL,
	"mime" text NOT NULL,
	"bytes" "bytea" NOT NULL,
	"size" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "expenses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"spent_on" date NOT NULL,
	"amount_cents" integer NOT NULL,
	"vendor" text NOT NULL,
	"category_id" uuid NOT NULL,
	"con_id" uuid,
	"account_id" uuid,
	"transaction_id" uuid,
	"note" text,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "expenses_amount_positive" CHECK ("expenses"."amount_cents" > 0)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "mileage_rates" (
	"year" integer PRIMARY KEY NOT NULL,
	"cents_per_mile" numeric(6, 2) NOT NULL,
	CONSTRAINT "mileage_rates_positive" CHECK ("mileage_rates"."cents_per_mile" > 0)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "mileage_trips" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"trip_on" date NOT NULL,
	"from_place" text NOT NULL,
	"to_place" text NOT NULL,
	"purpose" text NOT NULL,
	"miles" numeric(7, 1) NOT NULL,
	"odometer_start" numeric(9, 1),
	"odometer_end" numeric(9, 1),
	"round_trip" boolean DEFAULT false NOT NULL,
	"vehicle" text,
	"con_id" uuid,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mileage_trips_miles_positive" CHECK ("mileage_trips"."miles" > 0)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "statement_imports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"account_id" uuid NOT NULL,
	"filename" text NOT NULL,
	"format" text NOT NULL,
	"row_count" integer DEFAULT 0 NOT NULL,
	"imported_count" integer DEFAULT 0 NOT NULL,
	"uploaded_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "statement_imports_format_valid" CHECK ("statement_imports"."format" IN ('csv', 'ofx'))
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "vendor_rules" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"match_text" text NOT NULL,
	"category_id" uuid,
	"action" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "vendor_rules_action_valid" CHECK ("vendor_rules"."action" IN ('categorize', 'ignore')),
	CONSTRAINT "vendor_rules_category_required" CHECK ("vendor_rules"."action" = 'ignore' OR "vendor_rules"."category_id" IS NOT NULL)
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "bank_transactions" ADD CONSTRAINT "bank_transactions_account_id_expense_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."expense_accounts"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "bank_transactions" ADD CONSTRAINT "bank_transactions_import_id_statement_imports_id_fk" FOREIGN KEY ("import_id") REFERENCES "public"."statement_imports"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "expense_receipts" ADD CONSTRAINT "expense_receipts_expense_id_expenses_id_fk" FOREIGN KEY ("expense_id") REFERENCES "public"."expenses"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "expenses" ADD CONSTRAINT "expenses_category_id_expense_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."expense_categories"("id") ON DELETE restrict ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "expenses" ADD CONSTRAINT "expenses_con_id_cons_id_fk" FOREIGN KEY ("con_id") REFERENCES "public"."cons"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "expenses" ADD CONSTRAINT "expenses_account_id_expense_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."expense_accounts"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "expenses" ADD CONSTRAINT "expenses_transaction_id_bank_transactions_id_fk" FOREIGN KEY ("transaction_id") REFERENCES "public"."bank_transactions"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "mileage_trips" ADD CONSTRAINT "mileage_trips_con_id_cons_id_fk" FOREIGN KEY ("con_id") REFERENCES "public"."cons"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "statement_imports" ADD CONSTRAINT "statement_imports_account_id_expense_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."expense_accounts"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "vendor_rules" ADD CONSTRAINT "vendor_rules_category_id_expense_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."expense_categories"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "bank_transactions_status_idx" ON "bank_transactions" USING btree ("status");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "cons_start_idx" ON "cons" USING btree ("start_date");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "expense_receipts_expense_idx" ON "expense_receipts" USING btree ("expense_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "expenses_spent_on_idx" ON "expenses" USING btree ("spent_on");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "expenses_con_idx" ON "expenses" USING btree ("con_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "expenses_transaction_idx" ON "expenses" USING btree ("transaction_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "mileage_trips_trip_on_idx" ON "mileage_trips" USING btree ("trip_on");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "mileage_trips_con_idx" ON "mileage_trips" USING btree ("con_id");--> statement-breakpoint
-- P1 seed: expense categories (spec §3.4). Owner-editable afterwards; re-running is a no-op.
INSERT INTO "expense_categories" ("name", "counts_con_cost", "is_materials", "is_fuel", "sort") VALUES
	('Booth / table fee', true, false, false, 10),
	('Hotel', true, false, false, 20),
	('Travel: flights, rental car, parking, tolls', true, false, false, 30),
	('Fuel', true, false, true, 40),
	('Food & per diem', true, false, false, 50),
	('Con supplies (displays, bags, signage)', true, false, false, 60),
	('Shipping & postage', false, false, false, 70),
	('Materials: blanks, packaging', false, true, false, 80),
	('Ink', false, true, false, 90),
	('Printer maintenance & parts', false, true, false, 100),
	('Equipment', false, false, false, 110),
	('Software & subscriptions', false, false, false, 120),
	('Other', false, false, false, 130)
ON CONFLICT ("name") DO NOTHING;
