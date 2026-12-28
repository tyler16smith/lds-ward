CREATE TABLE "text_numbers" (
	"id" serial PRIMARY KEY NOT NULL,
	"group" text NOT NULL,
	"ward_id" integer,
	"number" text NOT NULL,
	CONSTRAINT "text_numbers_number_unique" UNIQUE("number"),
	CONSTRAINT "text_numbers_one_each" UNIQUE NULLS NOT DISTINCT("group","ward_id")
);
--> statement-breakpoint
CREATE TABLE "text_stops" (
	"group" text NOT NULL,
	"mobile" text NOT NULL,
	"stopped" boolean NOT NULL,
	"at" timestamp with time zone NOT NULL,
	CONSTRAINT "text_stops_group_mobile_pk" PRIMARY KEY("group","mobile")
);
--> statement-breakpoint
ALTER TABLE "portal_users" ADD COLUMN "alert_waiting" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "text_messages" ADD COLUMN "media" jsonb;--> statement-breakpoint
ALTER TABLE "text_messages" ADD COLUMN "number_group" text;--> statement-breakpoint
ALTER TABLE "text_messages" ADD COLUMN "provider_id" text;--> statement-breakpoint
ALTER TABLE "text_messages" ADD COLUMN "error" text;--> statement-breakpoint
ALTER TABLE "text_messages" ADD COLUMN "claimed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "text_messages" ADD COLUMN "tries" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "text_numbers" ADD CONSTRAINT "text_numbers_ward_id_wards_id_fk" FOREIGN KEY ("ward_id") REFERENCES "public"."wards"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "text_messages_waiting" ON "text_messages" USING btree ("send_at") WHERE "text_messages"."status" = 'waiting';--> statement-breakpoint
ALTER TABLE "text_messages" ADD CONSTRAINT "text_messages_provider_id_unique" UNIQUE("provider_id");--> statement-breakpoint
-- STOP to our one old number counts for all four.
INSERT INTO "text_stops" ("group", "mobile", "stopped", "at")
SELECT g, "mobile", true, min("at") FROM "text_opt_outs", unnest(ARRAY['executive_secretary', 'elders_quorum', 'relief_society', 'ward']) AS g
GROUP BY g, "mobile" ON CONFLICT DO NOTHING;--> statement-breakpoint
-- Twilio had these, so we can't tell what became of them. Our own job sends only "waiting".
UPDATE "text_messages" SET "status" = 'unknown' WHERE "status" IN ('scheduled', 'cancelling');
