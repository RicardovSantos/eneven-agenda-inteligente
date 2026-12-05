CREATE TABLE "anamnesis_templates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"name" text NOT NULL,
	"fields" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "anamnesis_templates_tenant_id_id_unique" UNIQUE("tenant_id","id"),
	CONSTRAINT "anamnesis_templates_name_check" CHECK (length(btrim("anamnesis_templates"."name")) between 1 and 60)
);
--> statement-breakpoint
CREATE TABLE "booking_anamnesis" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"booking_id" uuid NOT NULL,
	"customer_id" uuid NOT NULL,
	"answers" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"skipped" boolean DEFAULT false NOT NULL,
	"consent_at" timestamp with time zone,
	"imported_at" timestamp with time zone,
	"imported_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "booking_anamnesis_booking_unique" UNIQUE("booking_id"),
	CONSTRAINT "booking_anamnesis_skipped_check" CHECK ("booking_anamnesis"."skipped" = false or ("booking_anamnesis"."consent_at" is null and "booking_anamnesis"."answers" = '[]'::jsonb))
);
--> statement-breakpoint
ALTER TABLE "services" ADD COLUMN "anamnesis_template_id" uuid;--> statement-breakpoint
ALTER TABLE "services" ADD COLUMN "anamnesis_required" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "anamnesis_templates" ADD CONSTRAINT "anamnesis_templates_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking_anamnesis" ADD CONSTRAINT "booking_anamnesis_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking_anamnesis" ADD CONSTRAINT "booking_anamnesis_imported_by_user_id_users_id_fk" FOREIGN KEY ("imported_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking_anamnesis" ADD CONSTRAINT "booking_anamnesis_booking_fk" FOREIGN KEY ("tenant_id","booking_id") REFERENCES "public"."bookings"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking_anamnesis" ADD CONSTRAINT "booking_anamnesis_customer_fk" FOREIGN KEY ("tenant_id","customer_id") REFERENCES "public"."customers"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "anamnesis_templates_tenant_name_idx" ON "anamnesis_templates" USING btree ("tenant_id",lower("name"));--> statement-breakpoint
CREATE INDEX "booking_anamnesis_customer_idx" ON "booking_anamnesis" USING btree ("tenant_id","customer_id");--> statement-breakpoint
ALTER TABLE "services" ADD CONSTRAINT "services_anamnesis_template_fk" FOREIGN KEY ("tenant_id","anamnesis_template_id") REFERENCES "public"."anamnesis_templates"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "services" ADD CONSTRAINT "services_anamnesis_required_check" CHECK ("services"."anamnesis_required" = false or "services"."anamnesis_template_id" is not null);--> statement-breakpoint
insert into "anamnesis_templates" ("tenant_id", "name", "fields") select "tenant_id", 'Ficha padrão', "fields" from "anamnesis_settings" where jsonb_array_length("fields") > 0 on conflict do nothing;
--> statement-breakpoint
ALTER TABLE "anamnesis_templates" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "anamnesis_templates" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON "anamnesis_templates"
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
ALTER TABLE "booking_anamnesis" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "booking_anamnesis" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON "booking_anamnesis"
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
