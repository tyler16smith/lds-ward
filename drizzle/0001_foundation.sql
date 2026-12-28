CREATE TABLE "rate_limits" (
	"key" text PRIMARY KEY NOT NULL,
	"count" integer NOT NULL,
	"resets_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "appointments" ALTER COLUMN "slot_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "events" ALTER COLUMN "date" SET DATA TYPE date USING "date"::date;--> statement-breakpoint
-- Times were free text. Keep anything that isn't a clock time in the description.
CREATE FUNCTION "pg_temp"."ward_time"(value text) RETURNS time LANGUAGE plpgsql AS $$
BEGIN
	RETURN regexp_replace(btrim(value), '^(\d{1,2})\s*([AaPp][Mm])$', '\1:00 \2')::time;
EXCEPTION WHEN others THEN
	RETURN NULL;
END $$;--> statement-breakpoint
UPDATE "events" SET "description" = concat_ws(E'\n', "description", 'Time: ' || btrim("start_time"))
WHERE btrim("start_time") <> '' AND upper(btrim("start_time")) NOT IN ('TBD', 'TBA') AND "pg_temp"."ward_time"("start_time") IS NULL;--> statement-breakpoint
ALTER TABLE "events" ALTER COLUMN "start_time" SET DATA TYPE time USING "pg_temp"."ward_time"("start_time");--> statement-breakpoint
ALTER TABLE "sacrament_programs" ALTER COLUMN "date" SET DATA TYPE date USING "date"::date;--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "location_private" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "leaders" ADD COLUMN "contact_public" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "portal_users" ADD COLUMN "role" text DEFAULT 'activities' NOT NULL;--> statement-breakpoint
ALTER TABLE "portal_users" ADD COLUMN "must_change_password" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "semester" text DEFAULT 'Winter 2027' NOT NULL;--> statement-breakpoint
ALTER TABLE "survey_responses" ADD COLUMN "status" text DEFAULT 'pending' NOT NULL;--> statement-breakpoint
ALTER TABLE "survey_responses" ADD COLUMN "member_id" integer;--> statement-breakpoint
-- Homes and apartments are hidden on the public site until a leader changes it.
UPDATE "events" SET "location_private" = true WHERE "location" ~* '\m(apt|apartment|homes?)\M';--> statement-breakpoint
UPDATE "leaders" SET "contact_public" = true WHERE "featured";--> statement-breakpoint
-- Every existing account could already see everything. Leaders can narrow roles in the portal.
UPDATE "portal_users" SET "role" = 'bishopric';--> statement-breakpoint
-- Accounts seeded together share one password, so each person has to choose their own.
UPDATE "portal_users" SET "must_change_password" = true
WHERE "password_hash" IN (SELECT "password_hash" FROM "portal_users" GROUP BY "password_hash" HAVING count(*) > 1);--> statement-breakpoint
-- Surveys used to add the member right away. Link each one to the member it created.
UPDATE "survey_responses" SET "status" = 'added', "member_id" = (
	SELECT "m"."id" FROM "members" "m"
	WHERE "m"."name" = "survey_responses"."payload"->>'fullName'
		AND "m"."photo_url" IS NOT DISTINCT FROM "survey_responses"."photo_url"
	ORDER BY "m"."id" LIMIT 1
);--> statement-breakpoint
-- These were copied from the 2026 calendar. General conference is April 3-4, 2027 and Easter is March 28.
UPDATE "events" SET "date" = '2027-04-03' WHERE "title" = 'General Conference (Saturday)' AND "date" = '2027-04-04';--> statement-breakpoint
UPDATE "events" SET "date" = '2027-04-04' WHERE "title" = 'General Conference (Sunday)' AND "date" = '2027-04-05';--> statement-breakpoint
UPDATE "events" SET "date" = '2027-03-21' WHERE "title" = 'Palm Sunday Sacrament Meeting' AND "date" = '2027-03-29';--> statement-breakpoint
-- Clear rows that point at something already deleted, so the links below can be added. Bookings are kept.
DELETE FROM "date_night_signups" WHERE "date_night_id" NOT IN (SELECT "id" FROM "date_nights");--> statement-breakpoint
DELETE FROM "ride_signups" WHERE "ride_id" NOT IN (SELECT "id" FROM "rides");--> statement-breakpoint
DELETE FROM "he_group_members" WHERE "group_id" NOT IN (SELECT "id" FROM "he_groups");--> statement-breakpoint
DELETE FROM "rsvp_responses" WHERE "event_id" NOT IN (SELECT "id" FROM "rsvp_events");--> statement-breakpoint
DELETE FROM "sessions" WHERE "user_id" NOT IN (SELECT "id" FROM "portal_users");--> statement-breakpoint
UPDATE "appointments" SET "slot_id" = NULL WHERE "slot_id" NOT IN (SELECT "id" FROM "appointment_slots");--> statement-breakpoint
UPDATE "appointments" "a" SET "slot_id" = NULL
WHERE EXISTS (SELECT 1 FROM "appointments" "b" WHERE "b"."slot_id" = "a"."slot_id" AND "b"."id" < "a"."id");--> statement-breakpoint
CREATE INDEX "rate_limits_resets_at_idx" ON "rate_limits" USING btree ("resets_at");--> statement-breakpoint
ALTER TABLE "appointment_slots" ADD CONSTRAINT "appointment_slots_type_id_appointment_types_id_fk" FOREIGN KEY ("type_id") REFERENCES "public"."appointment_types"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_slot_id_appointment_slots_id_fk" FOREIGN KEY ("slot_id") REFERENCES "public"."appointment_slots"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "date_night_signups" ADD CONSTRAINT "date_night_signups_date_night_id_date_nights_id_fk" FOREIGN KEY ("date_night_id") REFERENCES "public"."date_nights"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "he_group_members" ADD CONSTRAINT "he_group_members_group_id_he_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."he_groups"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ride_signups" ADD CONSTRAINT "ride_signups_ride_id_rides_id_fk" FOREIGN KEY ("ride_id") REFERENCES "public"."rides"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rsvp_responses" ADD CONSTRAINT "rsvp_responses_event_id_rsvp_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."rsvp_events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_portal_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."portal_users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "survey_responses" ADD CONSTRAINT "survey_responses_member_id_members_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."members"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_slot_id_unique" UNIQUE("slot_id");