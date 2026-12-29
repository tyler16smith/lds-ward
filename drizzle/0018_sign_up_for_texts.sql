CREATE TABLE "phone_codes" (
	"mobile" text PRIMARY KEY NOT NULL,
	"code_hash" text NOT NULL,
	"tries" integer DEFAULT 0 NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "phone_sessions" (
	"id_hash" text PRIMARY KEY NOT NULL,
	"mobile" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "text_consents" (
	"id" serial PRIMARY KEY NOT NULL,
	"ward_id" integer NOT NULL,
	"mobile" text NOT NULL,
	"source" text NOT NULL,
	"wording" text NOT NULL,
	"adult" boolean NOT NULL,
	"choices" jsonb NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "text_held" (
	"provider_id" text PRIMARY KEY NOT NULL,
	"group" text NOT NULL,
	"mobile" text NOT NULL,
	"body" text NOT NULL,
	"pictures" integer DEFAULT 0 NOT NULL,
	"media" jsonb NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "text_questions" (
	"group" text NOT NULL,
	"mobile" text NOT NULL,
	"ward_ids" integer[] NOT NULL,
	"chosen" integer,
	"answer_id" text,
	"at" timestamp with time zone NOT NULL,
	CONSTRAINT "text_questions_group_mobile_pk" PRIMARY KEY("group","mobile")
);
--> statement-breakpoint
CREATE TABLE "text_signups" (
	"id" serial PRIMARY KEY NOT NULL,
	"ward_id" integer NOT NULL,
	"mobile" text NOT NULL,
	"agreed_at" timestamp with time zone NOT NULL,
	"left_at" timestamp with time zone,
	"off_groups" text[] DEFAULT '{}'::text[] NOT NULL,
	"off_categories" text[] DEFAULT '{}'::text[] NOT NULL
);
--> statement-breakpoint
DROP INDEX "wards_one_texting";--> statement-breakpoint
ALTER TABLE "text_messages" ADD COLUMN "category" text;--> statement-breakpoint
ALTER TABLE "wards" ADD COLUMN "sms_name" text;--> statement-breakpoint
ALTER TABLE "wards" ADD COLUMN "sms_name_wanted" text;--> statement-breakpoint
-- The ward that could already text keeps its name in its texts, without "Ward" at the end.
UPDATE "wards" SET "sms_name" = rtrim(left(regexp_replace(s."ward_name", ' (Ward|Branch)$', ''), 20))
  FROM "settings" s WHERE s."id" = "wards"."id" AND "wards"."texting";--> statement-breakpoint
UPDATE "wards" SET "sms_name" = 'Ward ' || "id" WHERE "texting" AND ("sms_name" IS NULL OR "sms_name" = '');--> statement-breakpoint
ALTER TABLE "text_consents" ADD CONSTRAINT "text_consents_ward_id_wards_id_fk" FOREIGN KEY ("ward_id") REFERENCES "public"."wards"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "text_signups" ADD CONSTRAINT "text_signups_ward_id_wards_id_fk" FOREIGN KEY ("ward_id") REFERENCES "public"."wards"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "text_consents_mobile_idx" ON "text_consents" USING btree ("mobile");--> statement-breakpoint
CREATE UNIQUE INDEX "text_signups_ward_mobile" ON "text_signups" USING btree ("ward_id","mobile");--> statement-breakpoint
CREATE INDEX "text_signups_mobile_idx" ON "text_signups" USING btree ("mobile");--> statement-breakpoint
ALTER TABLE "wards" ADD CONSTRAINT "wards_sms_name" CHECK (NOT "wards"."texting" OR "wards"."sms_name" IS NOT NULL);--> statement-breakpoint
ALTER TABLE "wards" ADD CONSTRAINT "wards_sms_name_length" CHECK (length("wards"."sms_name") BETWEEN 1 AND 20);