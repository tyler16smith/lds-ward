CREATE TABLE "text_log" (
	"id" serial PRIMARY KEY NOT NULL,
	"ward_id" integer NOT NULL,
	"thread_id" integer NOT NULL,
	"user_id" integer,
	"user_name" text NOT NULL,
	"action" text NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
-- The old code needs this index to save a text, but no ward can text yet, so nothing uses it while this deploys.
DROP INDEX "text_threads_ward_mobile";--> statement-breakpoint
ALTER TABLE "portal_users" ADD COLUMN "released_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "text_threads" ADD COLUMN "number_group" text DEFAULT 'executive_secretary' NOT NULL;--> statement-breakpoint
ALTER TABLE "text_threads" ADD COLUMN "assigned_to" integer;--> statement-breakpoint
ALTER TABLE "text_threads" ADD COLUMN "done_message_id" integer;--> statement-breakpoint
ALTER TABLE "text_log" ADD CONSTRAINT "text_log_ward_id_wards_id_fk" FOREIGN KEY ("ward_id") REFERENCES "public"."wards"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "text_log" ADD CONSTRAINT "text_log_thread_id_text_threads_id_fk" FOREIGN KEY ("thread_id") REFERENCES "public"."text_threads"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "text_log" ADD CONSTRAINT "text_log_user_id_portal_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."portal_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "text_log_thread_id_idx" ON "text_log" USING btree ("thread_id","at");--> statement-breakpoint
ALTER TABLE "text_threads" ADD CONSTRAINT "text_threads_assigned_to_portal_users_id_fk" FOREIGN KEY ("assigned_to") REFERENCES "public"."portal_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "text_threads_ward_group_mobile" ON "text_threads" USING btree ("ward_id","number_group","mobile");--> statement-breakpoint
ALTER TABLE "text_threads" ADD CONSTRAINT "text_threads_assigned_to_same_ward" FOREIGN KEY ("ward_id", "assigned_to") REFERENCES "portal_users" ("ward_id", "id") ON DELETE SET NULL ("assigned_to");--> statement-breakpoint
ALTER TABLE "text_log" ADD CONSTRAINT "text_log_thread_id_same_ward" FOREIGN KEY ("ward_id", "thread_id") REFERENCES "text_threads" ("ward_id", "id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "text_log" ADD CONSTRAINT "text_log_user_id_same_ward" FOREIGN KEY ("ward_id", "user_id") REFERENCES "portal_users" ("ward_id", "id") ON DELETE SET NULL ("user_id");--> statement-breakpoint
-- One conversation held every group's texts with a phone. Each group's go to a conversation of their own.
INSERT INTO "text_threads" ("ward_id", "mobile", "member_id", "number_group")
SELECT DISTINCT t."ward_id", t."mobile", t."member_id", COALESCE(m."number_group", m."organization")
FROM "text_threads" t JOIN "text_messages" m ON m."thread_id" = t."id"
WHERE COALESCE(m."number_group", m."organization", 'executive_secretary') <> 'executive_secretary';--> statement-breakpoint
-- What each leader had read stays read.
INSERT INTO "text_reads" ("user_id", "thread_id", "last_message_id", "alerted_message_id")
SELECT r."user_id", n."id", r."last_message_id", r."alerted_message_id"
FROM "text_reads" r JOIN "text_threads" o ON o."id" = r."thread_id" AND o."number_group" = 'executive_secretary'
JOIN "text_threads" n ON n."ward_id" = o."ward_id" AND n."mobile" = o."mobile" AND n."number_group" <> 'executive_secretary';--> statement-breakpoint
UPDATE "text_messages" m SET "thread_id" = n."id"
FROM "text_threads" o, "text_threads" n
WHERE m."thread_id" = o."id" AND n."ward_id" = o."ward_id" AND n."mobile" = o."mobile" AND n."id" <> o."id"
  AND n."number_group" = COALESCE(m."number_group", m."organization", 'executive_secretary');--> statement-breakpoint
DELETE FROM "text_threads" t WHERE NOT EXISTS (SELECT 1 FROM "text_messages" m WHERE m."thread_id" = t."id");
