CREATE TABLE "text_messages" (
	"id" serial PRIMARY KEY NOT NULL,
	"thread_id" integer NOT NULL,
	"direction" text NOT NULL,
	"body" text NOT NULL,
	"pictures" integer DEFAULT 0 NOT NULL,
	"kind" text NOT NULL,
	"reminder" text,
	"author_id" integer,
	"appointment_id" integer,
	"twilio_sid" text,
	"status" text NOT NULL,
	"error_code" integer,
	"send_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "text_messages_twilio_sid_unique" UNIQUE("twilio_sid")
);
--> statement-breakpoint
CREATE TABLE "text_opt_outs" (
	"mobile" text PRIMARY KEY NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "text_reads" (
	"user_id" integer NOT NULL,
	"thread_id" integer NOT NULL,
	"last_message_id" integer NOT NULL,
	CONSTRAINT "text_reads_user_id_thread_id_pk" PRIMARY KEY("user_id","thread_id")
);
--> statement-breakpoint
CREATE TABLE "text_threads" (
	"id" serial PRIMARY KEY NOT NULL,
	"mobile" text NOT NULL,
	"member_id" integer,
	CONSTRAINT "text_threads_mobile_unique" UNIQUE("mobile")
);
--> statement-breakpoint
ALTER TABLE "appointments" ADD COLUMN "member_id" integer;--> statement-breakpoint
ALTER TABLE "appointments" ADD COLUMN "texts_ok" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "text_messages" ADD CONSTRAINT "text_messages_thread_id_text_threads_id_fk" FOREIGN KEY ("thread_id") REFERENCES "public"."text_threads"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "text_messages" ADD CONSTRAINT "text_messages_author_id_portal_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."portal_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "text_messages" ADD CONSTRAINT "text_messages_appointment_id_appointments_id_fk" FOREIGN KEY ("appointment_id") REFERENCES "public"."appointments"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "text_reads" ADD CONSTRAINT "text_reads_user_id_portal_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."portal_users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "text_reads" ADD CONSTRAINT "text_reads_thread_id_text_threads_id_fk" FOREIGN KEY ("thread_id") REFERENCES "public"."text_threads"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "text_threads" ADD CONSTRAINT "text_threads_member_id_members_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."members"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "text_messages_thread_id_idx" ON "text_messages" USING btree ("thread_id","id");--> statement-breakpoint
CREATE INDEX "text_messages_created_at_idx" ON "text_messages" USING btree ("created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "text_messages_one_reminder" ON "text_messages" USING btree ("appointment_id","reminder","send_at") WHERE "text_messages"."reminder" IS NOT NULL AND "text_messages"."status" NOT IN ('cancelling', 'cancelled', 'failed');--> statement-breakpoint
CREATE INDEX "text_threads_member_id_idx" ON "text_threads" USING btree ("member_id");--> statement-breakpoint
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_member_id_members_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."members"("id") ON DELETE set null ON UPDATE no action;