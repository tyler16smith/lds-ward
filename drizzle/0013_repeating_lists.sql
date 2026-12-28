-- Lists that go out again every few months. The live site keeps running its old code while this is applied.
SET LOCAL lock_timeout = '5s';--> statement-breakpoint
CREATE TABLE "outreach_repeats" (
	"id" serial PRIMARY KEY NOT NULL,
	"ward_id" integer NOT NULL,
	"body" text NOT NULL,
	"type_id" integer,
	"audience" text NOT NULL,
	"rule" jsonb NOT NULL,
	"months" integer NOT NULL,
	"starts_on" date NOT NULL,
	"next_on" date NOT NULL,
	"created_by" integer,
	"organization" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "outreach" ADD COLUMN "repeat_id" integer;--> statement-breakpoint
ALTER TABLE "outreach_repeats" ADD CONSTRAINT "outreach_repeats_ward_id_wards_id_fk" FOREIGN KEY ("ward_id") REFERENCES "public"."wards"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outreach_repeats" ADD CONSTRAINT "outreach_repeats_type_id_appointment_types_id_fk" FOREIGN KEY ("type_id") REFERENCES "public"."appointment_types"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outreach_repeats" ADD CONSTRAINT "outreach_repeats_created_by_portal_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."portal_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "outreach_repeats_ward" ON "outreach_repeats" USING btree ("ward_id","id");--> statement-breakpoint
ALTER TABLE "outreach" ADD CONSTRAINT "outreach_repeat_id_outreach_repeats_id_fk" FOREIGN KEY ("repeat_id") REFERENCES "public"."outreach_repeats"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
-- Drizzle can't describe these: a repeat, its appointment type, its author and its lists are in the same ward.
ALTER TABLE "outreach_repeats" ADD CONSTRAINT "outreach_repeats_type_id_same_ward" FOREIGN KEY ("ward_id", "type_id") REFERENCES "appointment_types" ("ward_id", "id");--> statement-breakpoint
ALTER TABLE "outreach_repeats" ADD CONSTRAINT "outreach_repeats_created_by_same_ward" FOREIGN KEY ("ward_id", "created_by") REFERENCES "portal_users" ("ward_id", "id") ON DELETE SET NULL ("created_by");--> statement-breakpoint
ALTER TABLE "outreach" ADD CONSTRAINT "outreach_repeat_id_same_ward" FOREIGN KEY ("ward_id", "repeat_id") REFERENCES "outreach_repeats" ("ward_id", "id") ON DELETE SET NULL ("repeat_id");
