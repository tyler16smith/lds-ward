CREATE TABLE "text_pauses" (
	"what" text PRIMARY KEY NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "text_reports" (
	"id" serial PRIMARY KEY NOT NULL,
	"ward_id" integer NOT NULL,
	"mobile" text NOT NULL,
	"message_id" integer,
	"reason" text NOT NULL,
	"note" text,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"done_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "portal_users" ADD COLUMN "texts_paused_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "wards" ADD COLUMN "texts_paused_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "text_reports" ADD CONSTRAINT "text_reports_ward_id_wards_id_fk" FOREIGN KEY ("ward_id") REFERENCES "public"."wards"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "text_reports" ADD CONSTRAINT "text_reports_message_id_text_messages_id_fk" FOREIGN KEY ("message_id") REFERENCES "public"."text_messages"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "text_reports_at_idx" ON "text_reports" USING btree ("at");--> statement-breakpoint
ALTER TABLE "text_reports" ADD CONSTRAINT "text_reports_message_id_same_ward" FOREIGN KEY ("ward_id", "message_id") REFERENCES "text_messages" ("ward_id", "id") ON DELETE SET NULL ("message_id");
