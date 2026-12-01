CREATE TABLE "deposit_accounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"provider" text DEFAULT 'mercado_pago' NOT NULL,
	"provider_user_id" text NOT NULL,
	"account_email" text,
	"account_nickname" text,
	"access_token_enc" text NOT NULL,
	"refresh_token_enc" text NOT NULL,
	"token_expires_at" timestamp with time zone NOT NULL,
	"live_mode" boolean DEFAULT false NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"last_error" text,
	"connected_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "deposit_accounts_tenant_unique" UNIQUE("tenant_id"),
	CONSTRAINT "deposit_accounts_provider_check" CHECK ("deposit_accounts"."provider" in ('mercado_pago')),
	CONSTRAINT "deposit_accounts_status_check" CHECK ("deposit_accounts"."status" in ('active', 'needs_reconnect'))
);
--> statement-breakpoint
CREATE TABLE "deposit_settings" (
	"tenant_id" uuid PRIMARY KEY NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"amount_type" text DEFAULT 'percent' NOT NULL,
	"fixed_cents" integer,
	"percent" smallint,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "deposit_settings_amount_type_check" CHECK ("deposit_settings"."amount_type" in ('fixed', 'percent')),
	CONSTRAINT "deposit_settings_fixed_check" CHECK ("deposit_settings"."fixed_cents" is null or "deposit_settings"."fixed_cents" between 100 and 1000000),
	CONSTRAINT "deposit_settings_percent_check" CHECK ("deposit_settings"."percent" is null or "deposit_settings"."percent" between 1 and 100),
	CONSTRAINT "deposit_settings_amount_present" CHECK (("deposit_settings"."amount_type" = 'fixed' and "deposit_settings"."fixed_cents" is not null) or ("deposit_settings"."amount_type" = 'percent' and "deposit_settings"."percent" is not null))
);
--> statement-breakpoint
ALTER TABLE "deposit_accounts" ADD CONSTRAINT "deposit_accounts_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deposit_accounts" ADD CONSTRAINT "deposit_accounts_connected_by_user_id_users_id_fk" FOREIGN KEY ("connected_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deposit_settings" ADD CONSTRAINT "deposit_settings_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
REVOKE ALL ON "deposit_accounts" FROM agenda_app;
--> statement-breakpoint
ALTER TABLE "deposit_settings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "deposit_settings" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON "deposit_settings"
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
