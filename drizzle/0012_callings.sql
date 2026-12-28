-- `leaders` becomes every calling in the ward, and says which member holds each one.
-- The live site keeps running its old code while this is applied. It doesn't read the new columns.
SET LOCAL lock_timeout = '5s';--> statement-breakpoint
ALTER TABLE "leaders" ALTER COLUMN "name" SET DEFAULT 'TBD';--> statement-breakpoint
ALTER TABLE "leaders" ADD COLUMN "member_id" integer;--> statement-breakpoint
ALTER TABLE "leaders" ADD COLUMN "area" text DEFAULT 'other' NOT NULL;--> statement-breakpoint
ALTER TABLE "leaders" ADD COLUMN "listed" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "leaders" ADD COLUMN "since" date;--> statement-breakpoint
ALTER TABLE "leaders" ADD CONSTRAINT "leaders_member_id_members_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."members"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
-- Drizzle can't describe this one: a calling and its member are in the same ward.
ALTER TABLE "leaders" ADD CONSTRAINT "leaders_member_id_same_ward" FOREIGN KEY ("ward_id", "member_id") REFERENCES "members" ("ward_id", "id") ON DELETE SET NULL ("member_id");--> statement-breakpoint
CREATE INDEX "leaders_member" ON "leaders" USING btree ("member_id");--> statement-breakpoint
-- Everyone here so far is on the public page.
UPDATE "leaders" SET "listed" = true, "area" = CASE
  WHEN "organization" IS NOT NULL THEN "organization"
  WHEN "calling" ~* 'elders quorum' THEN 'elders_quorum'
  WHEN "calling" ~* 'relief society' THEN 'relief_society'
  WHEN "calling" ~* 'sunday school' THEN 'sunday_school'
  WHEN "calling" ~* '\m(bishop|counselor|clerk|secretary|exec sec)' THEN 'bishopric'
  ELSE 'other'
END;--> statement-breakpoint
-- Link a leader to a member with the same name, only if something else matches too and just one member does.
-- A name isn't enough, because a bishop and a member could share one.
UPDATE "leaders" SET "member_id" = "found"."member_id", "name" = "found"."name"
FROM (
  SELECT l."id", min(m."id") AS "member_id", min(m."name") AS "name"
  FROM "leaders" l
  JOIN "members" m ON m."ward_id" = l."ward_id" AND lower(trim(m."name")) = lower(trim(l."name"))
  WHERE lower(trim(m."email")) = lower(trim(l."email"))
    OR right(regexp_replace(m."phone", '\D', '', 'g'), 10) = right(nullif(regexp_replace(l."phone", '\D', '', 'g'), ''), 10)
    OR lower(trim(m."calling")) = lower(trim(l."calling"))
  GROUP BY l."id" HAVING count(*) = 1
) AS "found"
WHERE "leaders"."id" = "found"."id";
-- What was typed on each member moves later, with `npm run callings:move`. The code that is live now would show those
-- callings to the public, because it doesn't know about `listed`.
