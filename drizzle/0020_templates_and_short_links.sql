CREATE TABLE "short_links" (
	"token" text PRIMARY KEY NOT NULL,
	"ward_id" integer NOT NULL,
	"path" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "outreach" ADD COLUMN "page" text;--> statement-breakpoint
ALTER TABLE "outreach" ADD COLUMN "category" text;--> statement-breakpoint
ALTER TABLE "outreach" ADD COLUMN "template" text;--> statement-breakpoint
ALTER TABLE "outreach" ADD COLUMN "template_version" integer;--> statement-breakpoint
ALTER TABLE "outreach" ADD COLUMN "edited" boolean;--> statement-breakpoint
ALTER TABLE "outreach" ADD COLUMN "links_off" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "outreach_repeats" ADD COLUMN "page" text;--> statement-breakpoint
ALTER TABLE "outreach_repeats" ADD COLUMN "category" text;--> statement-breakpoint
ALTER TABLE "outreach_repeats" ADD COLUMN "template" text;--> statement-breakpoint
ALTER TABLE "outreach_repeats" ADD COLUMN "template_version" integer;--> statement-breakpoint
ALTER TABLE "outreach_repeats" ADD COLUMN "edited" boolean;--> statement-breakpoint
ALTER TABLE "text_messages" ADD COLUMN "template" text;--> statement-breakpoint
ALTER TABLE "text_messages" ADD COLUMN "template_version" integer;--> statement-breakpoint
ALTER TABLE "text_messages" ADD COLUMN "edited" boolean;--> statement-breakpoint
ALTER TABLE "short_links" ADD CONSTRAINT "short_links_ward_id_wards_id_fk" FOREIGN KEY ("ward_id") REFERENCES "public"."wards"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "short_links_ward_path" ON "short_links" USING btree ("ward_id","path");--> statement-breakpoint
CREATE INDEX "short_links_expires_at_idx" ON "short_links" USING btree ("expires_at");