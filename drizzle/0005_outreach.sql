CREATE TABLE "outreach" (
	"id" serial PRIMARY KEY NOT NULL,
	"request_key" text NOT NULL,
	"body" text NOT NULL,
	"type_id" integer,
	"audience" text NOT NULL,
	"created_by" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "outreach_request_key_unique" UNIQUE("request_key")
);
--> statement-breakpoint
CREATE TABLE "outreach_recipients" (
	"id" serial PRIMARY KEY NOT NULL,
	"outreach_id" integer NOT NULL,
	"member_id" integer NOT NULL,
	"token" text NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"skip_reason" text,
	"claimed_at" timestamp with time zone,
	CONSTRAINT "outreach_recipients_token_unique" UNIQUE("token")
);
--> statement-breakpoint
ALTER TABLE "text_messages" ADD COLUMN "recipient_id" integer;--> statement-breakpoint
ALTER TABLE "outreach" ADD CONSTRAINT "outreach_type_id_appointment_types_id_fk" FOREIGN KEY ("type_id") REFERENCES "public"."appointment_types"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outreach" ADD CONSTRAINT "outreach_created_by_portal_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."portal_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outreach_recipients" ADD CONSTRAINT "outreach_recipients_outreach_id_outreach_id_fk" FOREIGN KEY ("outreach_id") REFERENCES "public"."outreach"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outreach_recipients" ADD CONSTRAINT "outreach_recipients_member_id_members_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."members"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "outreach_recipients_once" ON "outreach_recipients" USING btree ("outreach_id","member_id");--> statement-breakpoint
CREATE INDEX "outreach_recipients_member_id_idx" ON "outreach_recipients" USING btree ("member_id");--> statement-breakpoint
ALTER TABLE "text_messages" ADD CONSTRAINT "text_messages_recipient_id_outreach_recipients_id_fk" FOREIGN KEY ("recipient_id") REFERENCES "public"."outreach_recipients"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "text_messages" ADD CONSTRAINT "text_messages_recipient_id_unique" UNIQUE("recipient_id");