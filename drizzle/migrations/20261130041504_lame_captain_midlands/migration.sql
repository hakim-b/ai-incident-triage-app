CREATE TABLE "dispatches" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "dispatches_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"user_id" uuid NOT NULL,
	"incident_id" bigint NOT NULL,
	"channel" text NOT NULL,
	"address" text DEFAULT '' NOT NULL,
	"attempt" smallint NOT NULL,
	"status" text NOT NULL,
	"error" text,
	"sent_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "dispatches_incident_id_attempt_key" UNIQUE("incident_id","attempt"),
	CONSTRAINT "dispatches_attempt_check" CHECK ("attempt" between 1 and 5),
	CONSTRAINT "dispatches_channel_check" CHECK ("channel" in ('email', 'webhook')),
	CONSTRAINT "dispatches_status_check" CHECK ("status" in ('sent', 'failed')),
	CONSTRAINT "dispatches_sent_at_check" CHECK (("status" = 'sent') = ("sent_at" is not null)),
	CONSTRAINT "dispatches_error_check" CHECK ("error" is null or (char_length("error") between 1 and 240 and "status" = 'failed')),
	CONSTRAINT "dispatches_address_length_check" CHECK (char_length("address") <= 2000)
);
--> statement-breakpoint
ALTER TABLE "dispatches" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "routes" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "routes_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"user_id" uuid NOT NULL,
	"tier" smallint NOT NULL,
	"label" text NOT NULL,
	"role" text NOT NULL,
	"channel" text DEFAULT 'email' NOT NULL,
	"address" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "routes_user_id_tier_key" UNIQUE("user_id","tier"),
	CONSTRAINT "routes_tier_check" CHECK ("tier" between 1 and 3),
	CONSTRAINT "routes_channel_check" CHECK ("channel" in ('email', 'webhook')),
	CONSTRAINT "routes_role_length_check" CHECK (char_length("role") between 2 and 80),
	CONSTRAINT "routes_address_length_check" CHECK (char_length("address") <= 2000)
);
--> statement-breakpoint
ALTER TABLE "routes" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "incidents" ADD COLUMN "acknowledged_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "incidents" ADD COLUMN "ack_source" text;--> statement-breakpoint
ALTER TABLE "incidents" ADD COLUMN "ack_token_hash" text;--> statement-breakpoint
ALTER TABLE "incidents" ADD COLUMN "ack_token_expires_at" timestamp with time zone;--> statement-breakpoint
UPDATE "incidents" SET "acknowledged_at" = "created_at", "ack_source" = 'desk' WHERE "status" = 'acknowledged' AND "acknowledged_at" IS NULL;--> statement-breakpoint
CREATE INDEX "dispatches_user_id_idx" ON "dispatches" ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "incidents_ack_token_hash_uidx" ON "incidents" ("ack_token_hash") WHERE "ack_token_hash" is not null;--> statement-breakpoint
CREATE INDEX "routes_user_id_idx" ON "routes" ("user_id");--> statement-breakpoint
ALTER TABLE "dispatches" ADD CONSTRAINT "dispatches_incident_id_incidents_id_fkey" FOREIGN KEY ("incident_id") REFERENCES "incidents"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "incidents" ADD CONSTRAINT "incidents_ack_source_check" CHECK ("ack_source" is null or "ack_source" in ('desk', 'recipient'));--> statement-breakpoint
ALTER TABLE "incidents" ADD CONSTRAINT "incidents_ack_pair_check" CHECK (("ack_source" is null) = ("acknowledged_at" is null));--> statement-breakpoint
ALTER TABLE "incidents" ADD CONSTRAINT "incidents_acknowledged_stamp_check" CHECK ("status" <> 'acknowledged' or ("ack_source" is not null and "acknowledged_at" is not null));--> statement-breakpoint
ALTER TABLE "incidents" ADD CONSTRAINT "incidents_ack_token_check" CHECK ("ack_token_hash" is null or "ack_token_hash" ~ '^[0-9a-f]{64}$');--> statement-breakpoint
ALTER TABLE "incidents" ADD CONSTRAINT "incidents_ack_token_pair_check" CHECK (("ack_token_hash" is null) = ("ack_token_expires_at" is null));--> statement-breakpoint
ALTER TABLE "routes" ADD CONSTRAINT "routes_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES auth.users("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "dispatches" ADD CONSTRAINT "dispatches_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES auth.users("id") ON DELETE CASCADE;--> statement-breakpoint
-- The app connects as the database owner, which bypasses RLS.
-- anon and authenticated get no access through the Data API.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE public.routes FROM anon;
    REVOKE ALL ON TABLE public.dispatches FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE public.routes FROM authenticated;
    REVOKE ALL ON TABLE public.dispatches FROM authenticated;
  END IF;
END $$;