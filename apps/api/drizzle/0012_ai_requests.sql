-- One row per assistant turn, including failed and stopped ones. Never holds prompts or content.
CREATE TABLE IF NOT EXISTS "ai_requests" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "project_id" uuid NOT NULL REFERENCES "projects"("id") ON DELETE cascade,
  "user_id" uuid REFERENCES "users"("id") ON DELETE set null,
  "provider" text NOT NULL,
  "model" text NOT NULL,
  "mode" text NOT NULL,
  "input_tokens" integer,
  "output_tokens" integer,
  "duration_ms" integer NOT NULL,
  "error_kind" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "ai_requests_project_created_idx" ON "ai_requests" ("project_id", "created_at");
