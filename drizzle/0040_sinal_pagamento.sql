ALTER TYPE "public"."booking_status" ADD VALUE 'awaiting_deposit';--> statement-breakpoint
CREATE TABLE "booking_deposits" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"booking_id" uuid NOT NULL,
	"amount_cents" integer NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"provider_user_id" text NOT NULL,
	"pix_payment_id" text,
	"pix_qr_code" text,
	"pix_qr_base64" text,
	"card_preference_id" text,
	"card_checkout_url" text,
	"charge_error" text,
	"paid_payment_id" text,
	"paid_method" text,
	"paid_at" timestamp with time zone,
	"checked_at" timestamp with time zone,
	"next_check_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "booking_deposits_booking_unique" UNIQUE("booking_id"),
	CONSTRAINT "booking_deposits_status_check" CHECK ("booking_deposits"."status" in ('pending', 'approved', 'expired', 'canceled', 'paid_after_cancel')),
	CONSTRAINT "booking_deposits_amount_check" CHECK ("booking_deposits"."amount_cents" >= 100)
);
--> statement-breakpoint
ALTER TABLE "booking_deposits" ADD CONSTRAINT "booking_deposits_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking_deposits" ADD CONSTRAINT "booking_deposits_booking_fk" FOREIGN KEY ("tenant_id","booking_id") REFERENCES "public"."bookings"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "booking_deposits_pending_idx" ON "booking_deposits" USING btree ("status","expires_at");--> statement-breakpoint
ALTER TABLE "booking_deposits" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "booking_deposits" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON "booking_deposits"
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
