ALTER TABLE "wards" ADD COLUMN "listed" boolean DEFAULT false NOT NULL;--> statement-breakpoint
-- The ward that was already here keeps its place on the front page.
UPDATE "wards" SET "listed" = true WHERE "slug" = 'provo-ysa-172';
