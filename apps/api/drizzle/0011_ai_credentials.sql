-- One encrypted key per provider, owned by a user account or by a project.
CREATE TABLE IF NOT EXISTS "ai_credentials" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "user_id" uuid REFERENCES "users"("id") ON DELETE cascade,
  "project_id" uuid REFERENCES "projects"("id") ON DELETE cascade,
  "provider" text NOT NULL,
  "encrypted_key" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "ai_credentials_one_owner" CHECK (num_nonnulls("user_id", "project_id") = 1),
  CONSTRAINT "ai_credentials_user_provider" UNIQUE ("user_id", "provider"),
  CONSTRAINT "ai_credentials_project_provider" UNIQUE ("project_id", "provider")
);
--> statement-breakpoint
-- Copy the existing Gemini keys. The old columns stay for one release.
INSERT INTO "ai_credentials" ("user_id", "provider", "encrypted_key")
SELECT "id", 'gemini', "encrypted_gemini_api_key" FROM "users"
WHERE "encrypted_gemini_api_key" IS NOT NULL
ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO "ai_credentials" ("project_id", "provider", "encrypted_key")
SELECT "project_id", 'gemini', "encrypted_api_key" FROM "project_ai_settings"
WHERE "provider" = 'gemini' AND "encrypted_api_key" IS NOT NULL
ON CONFLICT DO NOTHING;
