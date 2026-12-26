CREATE TABLE "business"."ic_system_prompts" (
    "id" TEXT PRIMARY KEY,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "image" TEXT NOT NULL,
    "video" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "workflow" TEXT NOT NULL,
    "workflow_agent" TEXT NOT NULL,
    "updated_by_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    UNIQUE ("workspace_id", "owner_namespace")
);

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."ic_system_prompts" TO "identity_app";
