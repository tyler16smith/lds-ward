CREATE TABLE "calendar_feeds" (
	"user_id" integer PRIMARY KEY NOT NULL,
	"token_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_read_at" timestamp with time zone,
	CONSTRAINT "calendar_feeds_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "google_calendars" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"email" text,
	"sealed_tokens" text,
	"calendar_id" text,
	"written" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"writing_until" timestamp with time zone,
	"busy" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"busy_asked_at" timestamp with time zone,
	"busy_read_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	CONSTRAINT "google_calendars_user_id_unique" UNIQUE("user_id")
);
--> statement-breakpoint
ALTER TABLE "portal_users" ADD COLUMN "leader_id" integer;--> statement-breakpoint
ALTER TABLE "calendar_feeds" ADD CONSTRAINT "calendar_feeds_user_id_portal_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."portal_users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "google_calendars" ADD CONSTRAINT "google_calendars_user_id_portal_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."portal_users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "portal_users" ADD CONSTRAINT "portal_users_leader_id_leaders_id_fk" FOREIGN KEY ("leader_id") REFERENCES "public"."leaders"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
-- Match accounts to leaders by email or exact name, but only when exactly one leader fits. The rest are chosen under Portal accounts.
UPDATE "portal_users" SET "leader_id" = (
	SELECT min("leaders"."id") FROM "leaders"
	WHERE lower(trim("leaders"."email")) = lower("portal_users"."email")
		OR lower(trim("leaders"."name")) = lower(trim("portal_users"."name"))
	HAVING count(*) = 1
);
