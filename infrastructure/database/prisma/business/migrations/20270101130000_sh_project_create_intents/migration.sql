CREATE TABLE "business"."project_create_intents" (
    "id" TEXT PRIMARY KEY CHECK ("id" ~ '^[a-f0-9]{64}$'),
    "name_hash" TEXT NOT NULL CHECK ("name_hash" ~ '^[a-f0-9]{64}$'),
    "project_id" TEXT NOT NULL CHECK (btrim("project_id") <> ''),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."project_create_intents" TO "project_app";
