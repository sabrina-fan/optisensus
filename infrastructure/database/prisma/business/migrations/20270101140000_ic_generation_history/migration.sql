CREATE TABLE "business"."generation_history" (
    "id" TEXT PRIMARY KEY,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "kind" TEXT NOT NULL CHECK ("kind" IN ('image', 'video')),
    "model" TEXT NOT NULL,
    "state" TEXT NOT NULL CHECK ("state" IN ('pending', 'succeeded', 'failed', 'cancelled')),
    "pending_review" BOOLEAN NOT NULL DEFAULT TRUE,
    "outputs" JSONB NOT NULL CHECK (jsonb_typeof("outputs") = 'array'),
    "version" INTEGER NOT NULL DEFAULT 1 CHECK ("version" > 0),
    "hidden_at" TIMESTAMP(3),
    "trashed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "generation_pending_visible" CHECK (
       "state" <> 'pending' OR ("pending_review" AND "hidden_at" IS NULL AND "trashed_at" IS NULL)
    )
);
CREATE INDEX "generation_history_project"
    ON "business"."generation_history" ("owner_namespace", "project_id", "kind", "created_at", "id");

CREATE TABLE "business"."generation_history_events" (
    "id" TEXT PRIMARY KEY,
    "history_id" TEXT NOT NULL REFERENCES "business"."generation_history" ("id") ON DELETE RESTRICT,
    "actor_id" TEXT NOT NULL,
    "action" TEXT NOT NULL CHECK ("action" IN ('hide', 'unhide', 'trash', 'restore')),
    "version" INTEGER NOT NULL CHECK ("version" > 0),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "generation_history_events_revision"
    ON "business"."generation_history_events" ("history_id", "version");

GRANT SELECT, UPDATE, INSERT ON TABLE "business"."generation_history" TO "assets_app";
GRANT SELECT, INSERT ON TABLE "business"."generation_history_events" TO "assets_app";
