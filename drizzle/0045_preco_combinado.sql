CREATE TABLE "billing_discounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"source" text NOT NULL,
	"coupon_id" uuid,
	"kind" text NOT NULL,
	"value" integer NOT NULL,
	"plan_id" uuid,
	"months" integer,
	"first_charge_at" timestamp with time zone,
	"ends_at" timestamp with time zone,
	"status" text DEFAULT 'active' NOT NULL,
	"reason" text NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ended_at" timestamp with time zone,
	"ended_reason" text,
	CONSTRAINT "billing_discounts_tenant_id_id_unique" UNIQUE("tenant_id","id"),
	CONSTRAINT "billing_discounts_source_check" CHECK ("billing_discounts"."source" in ('admin', 'coupon')),
	CONSTRAINT "billing_discounts_kind_check" CHECK ("billing_discounts"."kind" in ('fixed_price', 'percent')),
	CONSTRAINT "billing_discounts_status_check" CHECK ("billing_discounts"."status" in ('active', 'ended', 'revoked')),
	CONSTRAINT "billing_discounts_value_check" CHECK ("billing_discounts"."value" > 0 and ("billing_discounts"."kind" <> 'percent' or "billing_discounts"."value" <= 90)),
	CONSTRAINT "billing_discounts_fixed_plan_check" CHECK ("billing_discounts"."kind" <> 'fixed_price' or "billing_discounts"."plan_id" is not null),
	CONSTRAINT "billing_discounts_months_check" CHECK ("billing_discounts"."months" is null or ("billing_discounts"."months" between 1 and 36)),
	CONSTRAINT "billing_discounts_duration_check" CHECK ("billing_discounts"."months" is not null or "billing_discounts"."ends_at" is not null),
	CONSTRAINT "billing_discounts_ended_reason_check" CHECK ("billing_discounts"."ended_reason" is null or "billing_discounts"."ended_reason" in ('expired', 'revoked', 'plan_changed', 'replaced'))
);
--> statement-breakpoint
ALTER TABLE "billing_charges" ADD COLUMN "discount_id" uuid;--> statement-breakpoint
ALTER TABLE "billing_subscriptions" ADD COLUMN "discount_id" uuid;--> statement-breakpoint
ALTER TABLE "billing_discounts" ADD CONSTRAINT "billing_discounts_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "billing_discounts" ADD CONSTRAINT "billing_discounts_plan_id_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."plans"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "billing_discounts" ADD CONSTRAINT "billing_discounts_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "billing_discounts_tenant_idx" ON "billing_discounts" USING btree ("tenant_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "billing_discounts_one_active_idx" ON "billing_discounts" USING btree ("tenant_id") WHERE "billing_discounts"."status" = 'active';--> statement-breakpoint
ALTER TABLE "billing_charges" ADD CONSTRAINT "billing_charges_discount_id_billing_discounts_id_fk" FOREIGN KEY ("discount_id") REFERENCES "public"."billing_discounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "billing_subscriptions" ADD CONSTRAINT "billing_subscriptions_discount_id_billing_discounts_id_fk" FOREIGN KEY ("discount_id") REFERENCES "public"."billing_discounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
REVOKE ALL ON "billing_discounts" FROM agenda_app;--> statement-breakpoint
GRANT SELECT ON "billing_discounts" TO agenda_app;--> statement-breakpoint
ALTER TABLE "billing_discounts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "billing_discounts" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON "billing_discounts" USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
