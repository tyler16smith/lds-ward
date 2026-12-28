-- Only after the code that knows about wards is live. From here on, forgetting the ward is an error
-- instead of quietly saving to the first ward, so a second ward can be added.
ALTER TABLE "announcements" ALTER COLUMN "ward_id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "appointment_slots" ALTER COLUMN "ward_id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "appointment_type_leaders" ALTER COLUMN "ward_id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "appointment_types" ALTER COLUMN "ward_id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "appointments" ALTER COLUMN "ward_id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "date_night_signups" ALTER COLUMN "ward_id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "date_nights" ALTER COLUMN "ward_id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "events" ALTER COLUMN "ward_id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "he_group_members" ALTER COLUMN "ward_id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "he_groups" ALTER COLUMN "ward_id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "leader_date_changes" ALTER COLUMN "ward_id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "leader_hours" ALTER COLUMN "ward_id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "leaders" ALTER COLUMN "ward_id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "members" ALTER COLUMN "ward_id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "musical_signups" ALTER COLUMN "ward_id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "outreach" ALTER COLUMN "ward_id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "outreach_recipients" ALTER COLUMN "ward_id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "photos" ALTER COLUMN "ward_id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "portal_users" ALTER COLUMN "ward_id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "prayer_requests" ALTER COLUMN "ward_id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "ride_signups" ALTER COLUMN "ward_id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "rides" ALTER COLUMN "ward_id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "rsvp_events" ALTER COLUMN "ward_id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "rsvp_responses" ALTER COLUMN "ward_id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "sacrament_programs" ALTER COLUMN "ward_id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "survey_responses" ALTER COLUMN "ward_id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "text_messages" ALTER COLUMN "ward_id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "text_opt_outs" ALTER COLUMN "ward_id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "text_threads" ALTER COLUMN "ward_id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "appointment_types" DROP CONSTRAINT "appointment_types_slug_unique";--> statement-breakpoint
ALTER TABLE "text_threads" DROP CONSTRAINT "text_threads_mobile_unique";
