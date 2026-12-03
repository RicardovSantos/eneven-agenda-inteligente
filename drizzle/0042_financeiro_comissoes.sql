CREATE TABLE "commission_advances" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"professional_id" uuid NOT NULL,
	"amount_cents" integer NOT NULL,
	"date" date NOT NULL,
	"note" text,
	"closing_id" uuid,
	"created_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "commission_advances_amount_check" CHECK ("commission_advances"."amount_cents" > 0)
);
--> statement-breakpoint
CREATE TABLE "commission_closings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"professional_id" uuid NOT NULL,
	"period_start" date NOT NULL,
	"period_end" date NOT NULL,
	"bookings_count" integer NOT NULL,
	"gross_cents" integer NOT NULL,
	"commission_cents" integer NOT NULL,
	"advances_cents" integer DEFAULT 0 NOT NULL,
	"net_cents" integer NOT NULL,
	"paid_at" timestamp with time zone DEFAULT now() NOT NULL,
	"paid_method" text,
	"note" text,
	"created_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "commission_closings_tenant_id_id_unique" UNIQUE("tenant_id","id"),
	CONSTRAINT "commission_closings_period_check" CHECK ("commission_closings"."period_start" <= "commission_closings"."period_end"),
	CONSTRAINT "commission_closings_amounts_check" CHECK ("commission_closings"."gross_cents" >= 0 and "commission_closings"."commission_cents" >= 0 and "commission_closings"."advances_cents" >= 0)
);
--> statement-breakpoint
CREATE TABLE "finance_settings" (
	"tenant_id" uuid PRIMARY KEY NOT NULL,
	"payments_enabled" boolean DEFAULT false NOT NULL,
	"commissions_enabled" boolean DEFAULT false NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN "charged_cents" integer;--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN "payment_method" text;--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN "completed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN "commission_cents" integer;--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN "commission_closing_id" uuid;--> statement-breakpoint
ALTER TABLE "professional_services" ADD COLUMN "commission_percent" smallint;--> statement-breakpoint
ALTER TABLE "professionals" ADD COLUMN "commission_percent" smallint;--> statement-breakpoint
ALTER TABLE "commission_advances" ADD CONSTRAINT "commission_advances_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commission_advances" ADD CONSTRAINT "commission_advances_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commission_advances" ADD CONSTRAINT "commission_advances_professional_fk" FOREIGN KEY ("tenant_id","professional_id") REFERENCES "public"."professionals"("tenant_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commission_advances" ADD CONSTRAINT "commission_advances_closing_fk" FOREIGN KEY ("tenant_id","closing_id") REFERENCES "public"."commission_closings"("tenant_id","id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commission_closings" ADD CONSTRAINT "commission_closings_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commission_closings" ADD CONSTRAINT "commission_closings_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commission_closings" ADD CONSTRAINT "commission_closings_professional_fk" FOREIGN KEY ("tenant_id","professional_id") REFERENCES "public"."professionals"("tenant_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finance_settings" ADD CONSTRAINT "finance_settings_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "commission_advances_tenant_prof_idx" ON "commission_advances" USING btree ("tenant_id","professional_id");--> statement-breakpoint
CREATE INDEX "commission_closings_tenant_period_idx" ON "commission_closings" USING btree ("tenant_id","period_end");--> statement-breakpoint
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_commission_closing_fk" FOREIGN KEY ("tenant_id","commission_closing_id") REFERENCES "public"."commission_closings"("tenant_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_charged_check" CHECK ("bookings"."charged_cents" is null or "bookings"."charged_cents" >= 0);--> statement-breakpoint
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_commission_check" CHECK ("bookings"."commission_cents" is null or "bookings"."commission_cents" >= 0);--> statement-breakpoint
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_payment_method_check" CHECK ("bookings"."payment_method" is null or "bookings"."payment_method" in ('cash', 'pix', 'debit', 'credit', 'other'));--> statement-breakpoint
ALTER TABLE "professional_services" ADD CONSTRAINT "professional_services_commission_check" CHECK ("professional_services"."commission_percent" is null or "professional_services"."commission_percent" between 0 and 100);--> statement-breakpoint
ALTER TABLE "professionals" ADD CONSTRAINT "professionals_commission_check" CHECK ("professionals"."commission_percent" is null or "professionals"."commission_percent" between 0 and 100);--> statement-breakpoint
ALTER TABLE "finance_settings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "finance_settings" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON "finance_settings"
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
ALTER TABLE "commission_closings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "commission_closings" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON "commission_closings"
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
ALTER TABLE "commission_advances" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "commission_advances" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON "commission_advances"
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
