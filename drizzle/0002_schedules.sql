CREATE TABLE "appointment_type_leaders" (
	"type_id" integer NOT NULL,
	"leader_id" integer NOT NULL,
	CONSTRAINT "appointment_type_leaders_type_id_leader_id_pk" PRIMARY KEY("type_id","leader_id")
);
--> statement-breakpoint
CREATE TABLE "leader_date_changes" (
	"id" serial PRIMARY KEY NOT NULL,
	"leader_id" integer NOT NULL,
	"date" date NOT NULL,
	"kind" text NOT NULL,
	"starts" time,
	"ends" time
);
--> statement-breakpoint
CREATE TABLE "leader_hours" (
	"id" serial PRIMARY KEY NOT NULL,
	"leader_id" integer NOT NULL,
	"weekday" integer NOT NULL,
	"starts" time NOT NULL,
	"ends" time NOT NULL
);
--> statement-breakpoint
ALTER TABLE "appointment_slots" ADD COLUMN "moved" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "appointment_types" ADD COLUMN "minutes" integer DEFAULT 30 NOT NULL;--> statement-breakpoint
ALTER TABLE "appointment_types" ADD COLUMN "listed" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "appointments" ADD COLUMN "leader_id" integer;--> statement-breakpoint
ALTER TABLE "appointments" ADD COLUMN "leader_name" text;--> statement-breakpoint
ALTER TABLE "appointments" ADD COLUMN "type_id" integer;--> statement-breakpoint
ALTER TABLE "appointments" ADD COLUMN "starts_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "appointments" ADD COLUMN "ends_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "appointments" ADD COLUMN "status" text DEFAULT 'booked' NOT NULL;--> statement-breakpoint
ALTER TABLE "appointments" ADD COLUMN "manage_token" text;--> statement-breakpoint
ALTER TABLE "leaders" ADD COLUMN "takes_appointments" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "leaders" ADD COLUMN "break_minutes" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "appointment_type_leaders" ADD CONSTRAINT "appointment_type_leaders_type_id_appointment_types_id_fk" FOREIGN KEY ("type_id") REFERENCES "public"."appointment_types"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "appointment_type_leaders" ADD CONSTRAINT "appointment_type_leaders_leader_id_leaders_id_fk" FOREIGN KEY ("leader_id") REFERENCES "public"."leaders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leader_date_changes" ADD CONSTRAINT "leader_date_changes_leader_id_leaders_id_fk" FOREIGN KEY ("leader_id") REFERENCES "public"."leaders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leader_hours" ADD CONSTRAINT "leader_hours_leader_id_leaders_id_fk" FOREIGN KEY ("leader_id") REFERENCES "public"."leaders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_leader_id_leaders_id_fk" FOREIGN KEY ("leader_id") REFERENCES "public"."leaders"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_type_id_appointment_types_id_fk" FOREIGN KEY ("type_id") REFERENCES "public"."appointment_types"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "appointments_starts_at_idx" ON "appointments" USING btree ("starts_at");--> statement-breakpoint
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_manage_token_unique" UNIQUE("manage_token");--> statement-breakpoint
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_leader_needs_time" CHECK ("appointments"."leader_id" IS NULL OR ("appointments"."starts_at" IS NOT NULL AND "appointments"."ends_at" IS NOT NULL AND "appointments"."starts_at" < "appointments"."ends_at"));--> statement-breakpoint
-- Everything below is written by hand: it moves existing bookings and open times to the new tables.
UPDATE "appointments" "a" SET
	"starts_at" = "s"."starts_at", "ends_at" = "s"."ends_at", "leader_name" = "s"."leader_name", "type_id" = "s"."type_id"
FROM "appointment_slots" "s" WHERE "s"."id" = "a"."slot_id";--> statement-breakpoint
-- The leader a typed name means, by full name or like "Bishop Lee". Null unless exactly one fits.
CREATE FUNCTION "pg_temp"."leader_named"(typed text) RETURNS integer LANGUAGE sql AS $$
	SELECT CASE WHEN count(*) = 1 THEN min("id") END FROM "leaders"
	WHERE upper(btrim("name")) <> 'TBD' AND lower(btrim(typed)) IN (
		lower(btrim("name")),
		lower("calling" || ' ' || regexp_replace(btrim("name"), '^.*\s', ''))
	)
$$;--> statement-breakpoint
-- Oldest booking first. One that overlaps an earlier booking keeps its details but gets no leader, and the portal flags it.
DO $$
DECLARE
	booking record;
	matched integer;
BEGIN
	FOR booking IN
		SELECT * FROM "appointments" WHERE "starts_at" < "ends_at" ORDER BY "created_at", "id"
	LOOP
		matched := "pg_temp"."leader_named"(booking."leader_name");
		UPDATE "appointments" SET "leader_id" = matched
		WHERE "id" = booking."id" AND NOT EXISTS (
			SELECT 1 FROM "appointments" "other"
			WHERE "other"."leader_id" = matched
				AND "other"."starts_at" < booking."ends_at" AND "other"."ends_at" > booking."starts_at"
		);
	END LOOP;
END $$;--> statement-breakpoint
-- The ward's starting types. The bishop can change all of this under Schedules.
INSERT INTO "appointment_types" ("slug", "name", "description", "listed")
SELECT 'ministering', 'Ministering Interview', 'Talk about your ministering assignment.', false
WHERE EXISTS (SELECT 1 FROM "appointment_types")
ON CONFLICT ("slug") DO NOTHING;--> statement-breakpoint
UPDATE "appointment_types" SET "minutes" = 15 WHERE "slug" IN ('tr_renewal', 'endorsement', 'tithing', 'ministering');--> statement-breakpoint
INSERT INTO "appointment_type_leaders" ("type_id", "leader_id")
SELECT "t"."id", "l"."id" FROM "appointment_types" "t" CROSS JOIN "leaders" "l"
WHERE upper(btrim("l"."name")) <> 'TBD' AND (
	("l"."calling" ~* '^bishop$' AND "t"."slug" IN ('bishop', 'tr_renewal', 'living_ordinance', 'endorsement', 'tithing'))
	OR ("l"."calling" ~* '^(1st|2nd|first|second) counselor$' AND "t"."slug" IN ('tr_renewal', 'endorsement', 'other_leader'))
);--> statement-breakpoint
-- Open times nobody booked become extra hours. Any we can't match stay behind for a secretary to enter again.
WITH "open" AS (
	SELECT "id", "type_id", "pg_temp"."leader_named"("leader_name") AS "leader_id",
		"starts_at" AT TIME ZONE 'America/Denver' AS "starts", "ends_at" AT TIME ZONE 'America/Denver' AS "ends"
	FROM "appointment_slots" WHERE NOT "booked" AND "starts_at" > now()
), "usable" AS (
	SELECT * FROM "open" WHERE "leader_id" IS NOT NULL AND "starts" < "ends" AND "starts"::date = "ends"::date
), "extra" AS (
	INSERT INTO "leader_date_changes" ("leader_id", "date", "kind", "starts", "ends")
	SELECT DISTINCT "leader_id", "starts"::date, 'extra', "starts"::time, "ends"::time FROM "usable"
), "held" AS (
	INSERT INTO "appointment_type_leaders" ("type_id", "leader_id")
	SELECT DISTINCT "type_id", "leader_id" FROM "usable" ON CONFLICT DO NOTHING
)
UPDATE "appointment_slots" SET "moved" = true WHERE "id" IN (SELECT "id" FROM "usable");--> statement-breakpoint
UPDATE "leaders" SET "takes_appointments" = true WHERE "id" IN (SELECT "leader_id" FROM "appointment_type_leaders");--> statement-breakpoint
-- Two people can press Book in the same second, so the database itself refuses overlaps.
CREATE EXTENSION IF NOT EXISTS btree_gist;--> statement-breakpoint
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_no_overlap"
	EXCLUDE USING gist ("leader_id" WITH =, tstzrange("starts_at", "ends_at") WITH &&)
	WHERE ("status" = 'booked' AND "leader_id" IS NOT NULL);
