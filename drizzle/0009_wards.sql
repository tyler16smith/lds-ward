-- Several wards share the site. Every ward-owned row says which ward it belongs to.
--
-- The live site keeps running its old code while this is applied. So ward_id starts as 1, the only ward
-- there has been, and the old unique rules stay. The next migration takes both away, once the new code is live.
-- Every table is locked until this finishes. If the live site is busy with one, give up and change nothing.
SET LOCAL lock_timeout = '5s';--> statement-breakpoint
CREATE TABLE "wards" (
	"id" serial PRIMARY KEY NOT NULL,
	"slug" text NOT NULL,
	"texting" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "wards_slug_unique" UNIQUE("slug")
);--> statement-breakpoint
CREATE TABLE "ward_old_slugs" (
	"slug" text PRIMARY KEY NOT NULL,
	"ward_id" integer NOT NULL
);--> statement-breakpoint
ALTER TABLE "ward_old_slugs" ADD CONSTRAINT "ward_old_slugs_ward_id_wards_id_fk" FOREIGN KEY ("ward_id") REFERENCES "public"."wards"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "wards_one_texting" ON "wards" USING btree ("texting") WHERE "wards"."texting";--> statement-breakpoint
-- A database with settings is the 172nd's. A new one gets its wards from the seed.
INSERT INTO "wards" ("id", "slug", "texting") SELECT 1, 'provo-ysa-172', true WHERE EXISTS (SELECT 1 FROM "settings");--> statement-breakpoint
SELECT setval(pg_get_serial_sequence('wards', 'id'), 1) WHERE EXISTS (SELECT 1 FROM "wards");--> statement-breakpoint
ALTER TABLE "settings" ALTER COLUMN "id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "short_name" text DEFAULT '172nd Ward' NOT NULL;--> statement-breakpoint
ALTER TABLE "settings" ALTER COLUMN "short_name" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "city" text DEFAULT 'Provo, Utah' NOT NULL;--> statement-breakpoint
ALTER TABLE "settings" ALTER COLUMN "city" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "announcements" ADD COLUMN "ward_id" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "appointment_slots" ADD COLUMN "ward_id" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "appointment_type_leaders" ADD COLUMN "ward_id" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "appointment_types" ADD COLUMN "ward_id" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "appointments" ADD COLUMN "ward_id" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "date_night_signups" ADD COLUMN "ward_id" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "date_nights" ADD COLUMN "ward_id" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "ward_id" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "he_group_members" ADD COLUMN "ward_id" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "he_groups" ADD COLUMN "ward_id" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "leader_date_changes" ADD COLUMN "ward_id" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "leader_hours" ADD COLUMN "ward_id" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "leaders" ADD COLUMN "ward_id" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "members" ADD COLUMN "ward_id" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "musical_signups" ADD COLUMN "ward_id" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "outreach" ADD COLUMN "ward_id" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "outreach_recipients" ADD COLUMN "ward_id" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "photos" ADD COLUMN "ward_id" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "portal_users" ADD COLUMN "ward_id" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "prayer_requests" ADD COLUMN "ward_id" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "ride_signups" ADD COLUMN "ward_id" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "rides" ADD COLUMN "ward_id" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "rsvp_events" ADD COLUMN "ward_id" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "rsvp_responses" ADD COLUMN "ward_id" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "sacrament_programs" ADD COLUMN "ward_id" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "temple" text;--> statement-breakpoint
ALTER TABLE "survey_responses" ADD COLUMN "ward_id" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "text_messages" ADD COLUMN "ward_id" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "text_opt_outs" ADD COLUMN "ward_id" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "text_threads" ADD COLUMN "ward_id" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
UPDATE "settings" SET "temple" = 'Provo City Center Temple';--> statement-breakpoint
ALTER TABLE "text_opt_outs" DROP CONSTRAINT "text_opt_outs_pkey";--> statement-breakpoint
ALTER TABLE "text_opt_outs" ADD CONSTRAINT "text_opt_outs_ward_id_mobile_pk" PRIMARY KEY("ward_id","mobile");--> statement-breakpoint
ALTER TABLE "announcements" ADD CONSTRAINT "announcements_ward_id_wards_id_fk" FOREIGN KEY ("ward_id") REFERENCES "public"."wards"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "appointment_slots" ADD CONSTRAINT "appointment_slots_ward_id_wards_id_fk" FOREIGN KEY ("ward_id") REFERENCES "public"."wards"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "appointment_type_leaders" ADD CONSTRAINT "appointment_type_leaders_ward_id_wards_id_fk" FOREIGN KEY ("ward_id") REFERENCES "public"."wards"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "appointment_types" ADD CONSTRAINT "appointment_types_ward_id_wards_id_fk" FOREIGN KEY ("ward_id") REFERENCES "public"."wards"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_ward_id_wards_id_fk" FOREIGN KEY ("ward_id") REFERENCES "public"."wards"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "date_night_signups" ADD CONSTRAINT "date_night_signups_ward_id_wards_id_fk" FOREIGN KEY ("ward_id") REFERENCES "public"."wards"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "date_nights" ADD CONSTRAINT "date_nights_ward_id_wards_id_fk" FOREIGN KEY ("ward_id") REFERENCES "public"."wards"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_ward_id_wards_id_fk" FOREIGN KEY ("ward_id") REFERENCES "public"."wards"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "he_group_members" ADD CONSTRAINT "he_group_members_ward_id_wards_id_fk" FOREIGN KEY ("ward_id") REFERENCES "public"."wards"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "he_groups" ADD CONSTRAINT "he_groups_ward_id_wards_id_fk" FOREIGN KEY ("ward_id") REFERENCES "public"."wards"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leader_date_changes" ADD CONSTRAINT "leader_date_changes_ward_id_wards_id_fk" FOREIGN KEY ("ward_id") REFERENCES "public"."wards"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leader_hours" ADD CONSTRAINT "leader_hours_ward_id_wards_id_fk" FOREIGN KEY ("ward_id") REFERENCES "public"."wards"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leaders" ADD CONSTRAINT "leaders_ward_id_wards_id_fk" FOREIGN KEY ("ward_id") REFERENCES "public"."wards"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "members" ADD CONSTRAINT "members_ward_id_wards_id_fk" FOREIGN KEY ("ward_id") REFERENCES "public"."wards"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "musical_signups" ADD CONSTRAINT "musical_signups_ward_id_wards_id_fk" FOREIGN KEY ("ward_id") REFERENCES "public"."wards"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outreach" ADD CONSTRAINT "outreach_ward_id_wards_id_fk" FOREIGN KEY ("ward_id") REFERENCES "public"."wards"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outreach_recipients" ADD CONSTRAINT "outreach_recipients_ward_id_wards_id_fk" FOREIGN KEY ("ward_id") REFERENCES "public"."wards"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "photos" ADD CONSTRAINT "photos_ward_id_wards_id_fk" FOREIGN KEY ("ward_id") REFERENCES "public"."wards"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "portal_users" ADD CONSTRAINT "portal_users_ward_id_wards_id_fk" FOREIGN KEY ("ward_id") REFERENCES "public"."wards"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prayer_requests" ADD CONSTRAINT "prayer_requests_ward_id_wards_id_fk" FOREIGN KEY ("ward_id") REFERENCES "public"."wards"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ride_signups" ADD CONSTRAINT "ride_signups_ward_id_wards_id_fk" FOREIGN KEY ("ward_id") REFERENCES "public"."wards"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rides" ADD CONSTRAINT "rides_ward_id_wards_id_fk" FOREIGN KEY ("ward_id") REFERENCES "public"."wards"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rsvp_events" ADD CONSTRAINT "rsvp_events_ward_id_wards_id_fk" FOREIGN KEY ("ward_id") REFERENCES "public"."wards"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rsvp_responses" ADD CONSTRAINT "rsvp_responses_ward_id_wards_id_fk" FOREIGN KEY ("ward_id") REFERENCES "public"."wards"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sacrament_programs" ADD CONSTRAINT "sacrament_programs_ward_id_wards_id_fk" FOREIGN KEY ("ward_id") REFERENCES "public"."wards"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "settings" ADD CONSTRAINT "settings_id_wards_id_fk" FOREIGN KEY ("id") REFERENCES "public"."wards"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "survey_responses" ADD CONSTRAINT "survey_responses_ward_id_wards_id_fk" FOREIGN KEY ("ward_id") REFERENCES "public"."wards"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "text_messages" ADD CONSTRAINT "text_messages_ward_id_wards_id_fk" FOREIGN KEY ("ward_id") REFERENCES "public"."wards"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "text_opt_outs" ADD CONSTRAINT "text_opt_outs_ward_id_wards_id_fk" FOREIGN KEY ("ward_id") REFERENCES "public"."wards"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "text_threads" ADD CONSTRAINT "text_threads_ward_id_wards_id_fk" FOREIGN KEY ("ward_id") REFERENCES "public"."wards"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "announcements_ward" ON "announcements" USING btree ("ward_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "appointment_slots_ward" ON "appointment_slots" USING btree ("ward_id","id");--> statement-breakpoint
CREATE INDEX "appointment_type_leaders_ward" ON "appointment_type_leaders" USING btree ("ward_id");--> statement-breakpoint
CREATE UNIQUE INDEX "appointment_types_ward" ON "appointment_types" USING btree ("ward_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "appointment_types_ward_slug" ON "appointment_types" USING btree ("ward_id","slug");--> statement-breakpoint
CREATE UNIQUE INDEX "appointments_ward" ON "appointments" USING btree ("ward_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "date_night_signups_ward" ON "date_night_signups" USING btree ("ward_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "date_nights_ward" ON "date_nights" USING btree ("ward_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "events_ward" ON "events" USING btree ("ward_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "he_group_members_ward" ON "he_group_members" USING btree ("ward_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "he_groups_ward" ON "he_groups" USING btree ("ward_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "leader_date_changes_ward" ON "leader_date_changes" USING btree ("ward_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "leader_hours_ward" ON "leader_hours" USING btree ("ward_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "leaders_ward" ON "leaders" USING btree ("ward_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "members_ward" ON "members" USING btree ("ward_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "musical_signups_ward" ON "musical_signups" USING btree ("ward_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "outreach_ward" ON "outreach" USING btree ("ward_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "outreach_recipients_ward" ON "outreach_recipients" USING btree ("ward_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "photos_ward" ON "photos" USING btree ("ward_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "portal_users_ward" ON "portal_users" USING btree ("ward_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "prayer_requests_ward" ON "prayer_requests" USING btree ("ward_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "ride_signups_ward" ON "ride_signups" USING btree ("ward_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "rides_ward" ON "rides" USING btree ("ward_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "rsvp_events_ward" ON "rsvp_events" USING btree ("ward_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "rsvp_responses_ward" ON "rsvp_responses" USING btree ("ward_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "sacrament_programs_ward" ON "sacrament_programs" USING btree ("ward_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "survey_responses_ward" ON "survey_responses" USING btree ("ward_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "text_messages_ward" ON "text_messages" USING btree ("ward_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "text_threads_ward" ON "text_threads" USING btree ("ward_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "text_threads_ward_mobile" ON "text_threads" USING btree ("ward_id","mobile");--> statement-breakpoint
-- A row can only point at rows in its own ward. Drizzle can't describe these: when a leader is deleted, only
-- leader_id may be emptied, never ward_id. A new link between ward-owned tables needs one too.
ALTER TABLE "leader_hours" ADD CONSTRAINT "leader_hours_leader_id_same_ward" FOREIGN KEY ("ward_id", "leader_id") REFERENCES "leaders" ("ward_id", "id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "leader_date_changes" ADD CONSTRAINT "leader_date_changes_leader_id_same_ward" FOREIGN KEY ("ward_id", "leader_id") REFERENCES "leaders" ("ward_id", "id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "appointment_type_leaders" ADD CONSTRAINT "appointment_type_leaders_type_id_same_ward" FOREIGN KEY ("ward_id", "type_id") REFERENCES "appointment_types" ("ward_id", "id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "appointment_type_leaders" ADD CONSTRAINT "appointment_type_leaders_leader_id_same_ward" FOREIGN KEY ("ward_id", "leader_id") REFERENCES "leaders" ("ward_id", "id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "appointment_slots" ADD CONSTRAINT "appointment_slots_type_id_same_ward" FOREIGN KEY ("ward_id", "type_id") REFERENCES "appointment_types" ("ward_id", "id");--> statement-breakpoint
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_slot_id_same_ward" FOREIGN KEY ("ward_id", "slot_id") REFERENCES "appointment_slots" ("ward_id", "id");--> statement-breakpoint
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_leader_id_same_ward" FOREIGN KEY ("ward_id", "leader_id") REFERENCES "leaders" ("ward_id", "id") ON DELETE SET NULL ("leader_id");--> statement-breakpoint
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_type_id_same_ward" FOREIGN KEY ("ward_id", "type_id") REFERENCES "appointment_types" ("ward_id", "id");--> statement-breakpoint
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_member_id_same_ward" FOREIGN KEY ("ward_id", "member_id") REFERENCES "members" ("ward_id", "id") ON DELETE SET NULL ("member_id");--> statement-breakpoint
ALTER TABLE "members" ADD CONSTRAINT "members_text_consent_by_same_ward" FOREIGN KEY ("ward_id", "text_consent_by") REFERENCES "portal_users" ("ward_id", "id") ON DELETE SET NULL ("text_consent_by");--> statement-breakpoint
ALTER TABLE "survey_responses" ADD CONSTRAINT "survey_responses_member_id_same_ward" FOREIGN KEY ("ward_id", "member_id") REFERENCES "members" ("ward_id", "id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "date_night_signups" ADD CONSTRAINT "date_night_signups_date_night_id_same_ward" FOREIGN KEY ("ward_id", "date_night_id") REFERENCES "date_nights" ("ward_id", "id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "ride_signups" ADD CONSTRAINT "ride_signups_ride_id_same_ward" FOREIGN KEY ("ward_id", "ride_id") REFERENCES "rides" ("ward_id", "id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "he_group_members" ADD CONSTRAINT "he_group_members_group_id_same_ward" FOREIGN KEY ("ward_id", "group_id") REFERENCES "he_groups" ("ward_id", "id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "rsvp_responses" ADD CONSTRAINT "rsvp_responses_event_id_same_ward" FOREIGN KEY ("ward_id", "event_id") REFERENCES "rsvp_events" ("ward_id", "id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "portal_users" ADD CONSTRAINT "portal_users_leader_id_same_ward" FOREIGN KEY ("ward_id", "leader_id") REFERENCES "leaders" ("ward_id", "id") ON DELETE SET NULL ("leader_id");--> statement-breakpoint
ALTER TABLE "text_threads" ADD CONSTRAINT "text_threads_member_id_same_ward" FOREIGN KEY ("ward_id", "member_id") REFERENCES "members" ("ward_id", "id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "text_messages" ADD CONSTRAINT "text_messages_thread_id_same_ward" FOREIGN KEY ("ward_id", "thread_id") REFERENCES "text_threads" ("ward_id", "id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "text_messages" ADD CONSTRAINT "text_messages_author_id_same_ward" FOREIGN KEY ("ward_id", "author_id") REFERENCES "portal_users" ("ward_id", "id") ON DELETE SET NULL ("author_id");--> statement-breakpoint
ALTER TABLE "text_messages" ADD CONSTRAINT "text_messages_appointment_id_same_ward" FOREIGN KEY ("ward_id", "appointment_id") REFERENCES "appointments" ("ward_id", "id") ON DELETE SET NULL ("appointment_id");--> statement-breakpoint
ALTER TABLE "text_messages" ADD CONSTRAINT "text_messages_recipient_id_same_ward" FOREIGN KEY ("ward_id", "recipient_id") REFERENCES "outreach_recipients" ("ward_id", "id") ON DELETE SET NULL ("recipient_id");--> statement-breakpoint
ALTER TABLE "outreach" ADD CONSTRAINT "outreach_type_id_same_ward" FOREIGN KEY ("ward_id", "type_id") REFERENCES "appointment_types" ("ward_id", "id");--> statement-breakpoint
ALTER TABLE "outreach" ADD CONSTRAINT "outreach_created_by_same_ward" FOREIGN KEY ("ward_id", "created_by") REFERENCES "portal_users" ("ward_id", "id") ON DELETE SET NULL ("created_by");--> statement-breakpoint
ALTER TABLE "outreach_recipients" ADD CONSTRAINT "outreach_recipients_outreach_id_same_ward" FOREIGN KEY ("ward_id", "outreach_id") REFERENCES "outreach" ("ward_id", "id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "outreach_recipients" ADD CONSTRAINT "outreach_recipients_member_id_same_ward" FOREIGN KEY ("ward_id", "member_id") REFERENCES "members" ("ward_id", "id") ON DELETE CASCADE;
