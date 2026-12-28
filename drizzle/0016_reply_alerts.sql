ALTER TABLE "portal_users" ADD COLUMN "alert_mobile" text;--> statement-breakpoint
ALTER TABLE "portal_users" ADD COLUMN "alerts_ok_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "portal_users" ADD COLUMN "alert_backup" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "portal_users" ADD COLUMN "alerted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "portal_users" ADD COLUMN "alert_sid" text;--> statement-breakpoint
ALTER TABLE "text_reads" ADD COLUMN "alerted_message_id" integer;