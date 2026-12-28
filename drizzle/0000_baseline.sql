CREATE TABLE "announcements" (
	"id" serial PRIMARY KEY NOT NULL,
	"body" text NOT NULL,
	"is_new" boolean DEFAULT true NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "appointment_slots" (
	"id" serial PRIMARY KEY NOT NULL,
	"type_id" integer NOT NULL,
	"leader_name" text NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"booked" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "appointment_types" (
	"id" serial PRIMARY KEY NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"description" text,
	CONSTRAINT "appointment_types_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "appointments" (
	"id" serial PRIMARY KEY NOT NULL,
	"slot_id" integer NOT NULL,
	"name" text NOT NULL,
	"phone" text NOT NULL,
	"email" text,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "date_night_signups" (
	"id" serial PRIMARY KEY NOT NULL,
	"date_night_id" integer NOT NULL,
	"name" text NOT NULL,
	"gender" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "date_nights" (
	"id" serial PRIMARY KEY NOT NULL,
	"host" text NOT NULL,
	"activity" text NOT NULL,
	"guy_spots" integer NOT NULL,
	"girl_spots" integer NOT NULL,
	"meet_at" text NOT NULL,
	"pickup" text,
	"notes" text,
	"manage_token" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "events" (
	"id" serial PRIMARY KEY NOT NULL,
	"date" text NOT NULL,
	"start_time" text,
	"title" text NOT NULL,
	"location" text,
	"description" text,
	"organization" text
);
--> statement-breakpoint
CREATE TABLE "he_group_members" (
	"id" serial PRIMARY KEY NOT NULL,
	"group_id" integer NOT NULL,
	"apartment" text,
	"name" text NOT NULL,
	"is_leader" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "he_groups" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"semester" text NOT NULL,
	"leaders" text
);
--> statement-breakpoint
CREATE TABLE "leaders" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"calling" text NOT NULL,
	"phone" text,
	"email" text,
	"bio" text,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"featured" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "members" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"phone" text,
	"email" text,
	"birthday" text,
	"calling" text,
	"photo_url" text
);
--> statement-breakpoint
CREATE TABLE "musical_signups" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"piece" text NOT NULL,
	"preferred_date" text,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "photos" (
	"id" serial PRIMARY KEY NOT NULL,
	"url" text NOT NULL,
	"activity" text,
	"submitter" text,
	"approved" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "portal_users" (
	"id" serial PRIMARY KEY NOT NULL,
	"email" text NOT NULL,
	"password_hash" text NOT NULL,
	"name" text NOT NULL,
	CONSTRAINT "portal_users_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "prayer_requests" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ride_signups" (
	"id" serial PRIMARY KEY NOT NULL,
	"ride_id" integer NOT NULL,
	"name" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "rides" (
	"id" serial PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"name" text NOT NULL,
	"destination" text NOT NULL,
	"when_text" text NOT NULL,
	"seats" integer,
	"notes" text,
	"manage_token" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "rsvp_events" (
	"id" serial PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"details" text,
	"open" boolean DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE TABLE "rsvp_responses" (
	"id" serial PRIMARY KEY NOT NULL,
	"event_id" integer NOT NULL,
	"name" text NOT NULL,
	"attending" boolean NOT NULL,
	"guests" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sacrament_programs" (
	"id" serial PRIMARY KEY NOT NULL,
	"date" text NOT NULL,
	"presiding" text,
	"conducting" text,
	"chorister" text,
	"organist" text,
	"opening_hymn" text,
	"invocation" text,
	"sacrament_hymn" text,
	"speakers" text,
	"closing_hymn" text,
	"benediction" text,
	"announcements" text,
	"published" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "settings" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"ward_name" text NOT NULL,
	"stake_name" text NOT NULL,
	"tagline" text NOT NULL,
	"sacrament_time" text NOT NULL,
	"second_hour_time" text NOT NULL,
	"address" text NOT NULL,
	"maps_query" text NOT NULL,
	"groupme_url" text,
	"welcome_letter" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "survey_responses" (
	"id" serial PRIMARY KEY NOT NULL,
	"payload" jsonb NOT NULL,
	"photo_url" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
