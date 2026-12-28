ALTER TABLE "members" ADD COLUMN "gender" text;--> statement-breakpoint
ALTER TABLE "members" ADD COLUMN "organization" text;--> statement-breakpoint
ALTER TABLE "members" ADD COLUMN "mobile" text;--> statement-breakpoint
ALTER TABLE "members" ADD COLUMN "text_consent_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "members" ADD COLUMN "text_consent_source" text;--> statement-breakpoint
ALTER TABLE "members" ADD COLUMN "text_consent_by" integer;--> statement-breakpoint
ALTER TABLE "members" ADD CONSTRAINT "members_text_consent_by_portal_users_id_fk" FOREIGN KEY ("text_consent_by") REFERENCES "public"."portal_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
-- Written by hand: read the numbers we already have, the same way toMobile() in shared/texting.ts does.
-- Nobody has agreed to texts yet, so consent stays empty.
UPDATE "members" SET "mobile" = '+1' || right(regexp_replace("phone", '[\s().-]', '', 'g'), 10)
WHERE regexp_replace("phone", '[\s().-]', '', 'g') ~ '^(\+?1)?[2-9]\d{2}[2-9]\d{6}$';
