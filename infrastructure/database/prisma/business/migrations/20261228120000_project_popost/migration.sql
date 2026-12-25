-- CreateTable
CREATE TABLE "business"."popost_projects" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "owner_user_id" TEXT NOT NULL,
    "request_key" TEXT NOT NULL,
    "request_hash" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "latest_version" INTEGER NOT NULL DEFAULT 1,
    "created_by_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "popost_projects_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "popost_projects_workbench_check" CHECK ("workbench" = 'ic'),
    CONSTRAINT "popost_projects_request_key_check" CHECK (char_length("request_key") BETWEEN 1 AND 128),
    CONSTRAINT "popost_projects_request_hash_check" CHECK (char_length("request_hash") = 64),
    CONSTRAINT "popost_projects_name_check" CHECK (char_length("name") BETWEEN 1 AND 60),
    CONSTRAINT "popost_projects_version_check" CHECK ("latest_version" >= 1),
    CONSTRAINT "popost_projects_owner_check" CHECK (char_length("owner_user_id") BETWEEN 1 AND 128),
    CONSTRAINT "popost_projects_creator_check" CHECK (char_length("created_by_user_id") BETWEEN 1 AND 128)
);

-- CreateTable
CREATE TABLE "business"."popost_versions" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "owner_user_id" TEXT NOT NULL,
    "popost_id" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "snapshot_json" JSONB NOT NULL,
    "snapshot_digest" TEXT NOT NULL,
    "created_by_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "popost_versions_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "popost_versions_workbench_check" CHECK ("workbench" = 'ic'),
    CONSTRAINT "popost_versions_version_check" CHECK ("version" >= 1),
    CONSTRAINT "popost_versions_name_check" CHECK (char_length("name") BETWEEN 1 AND 60),
    CONSTRAINT "popost_versions_digest_check" CHECK (char_length("snapshot_digest") = 64),
    CONSTRAINT "popost_versions_creator_check" CHECK (char_length("created_by_user_id") BETWEEN 1 AND 128),
    CONSTRAINT "popost_versions_project_fkey" FOREIGN KEY ("popost_id") REFERENCES "business"."popost_projects"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "business"."popost_renders" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "owner_user_id" TEXT NOT NULL,
    "popost_id" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "request_key" TEXT NOT NULL,
    "request_hash" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "engine" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "attempt" INTEGER NOT NULL DEFAULT 1,
    "snapshot_digest" TEXT NOT NULL,
    "plan_digest" TEXT NOT NULL,
    "output_version_id" TEXT,
    "output_sha256" TEXT,
    "output_bytes" BIGINT,
    "file_name" TEXT,
    "content_type" TEXT,
    "manifest_json" JSONB NOT NULL,
    "error_code" TEXT,
    "error_message" TEXT,
    "created_by_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "popost_renders_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "popost_renders_workbench_check" CHECK ("workbench" = 'ic'),
    CONSTRAINT "popost_renders_kind_check" CHECK ("kind" IN ('preview', 'render')),
    CONSTRAINT "popost_renders_engine_check" CHECK ("engine" IN ('self', 'internal-popost')),
    CONSTRAINT "popost_renders_status_check" CHECK ("status" IN ('pending', 'succeeded', 'failed')),
    CONSTRAINT "popost_renders_attempt_check" CHECK ("attempt" >= 1),
    CONSTRAINT "popost_renders_request_key_check" CHECK (char_length("request_key") BETWEEN 1 AND 128),
    CONSTRAINT "popost_renders_request_hash_check" CHECK (char_length("request_hash") = 64),
    CONSTRAINT "popost_renders_snapshot_digest_check" CHECK (char_length("snapshot_digest") = 64),
    CONSTRAINT "popost_renders_plan_digest_check" CHECK (char_length("plan_digest") = 64),
    CONSTRAINT "popost_renders_output_sha256_check" CHECK ("output_sha256" IS NULL OR char_length("output_sha256") = 64),
    CONSTRAINT "popost_renders_creator_check" CHECK (char_length("created_by_user_id") BETWEEN 1 AND 128)
);

-- CreateIndex
CREATE UNIQUE INDEX "popost_projects_request_key" ON "business"."popost_projects"("workspace_id", "owner_namespace", "workbench", "project_id", "owner_user_id", "request_key");
CREATE INDEX "popost_projects_owner_updated_idx" ON "business"."popost_projects"("workspace_id", "owner_namespace", "workbench", "project_id", "owner_user_id", "updated_at");
CREATE UNIQUE INDEX "popost_versions_popost_version" ON "business"."popost_versions"("popost_id", "version");
CREATE INDEX "popost_versions_scope_idx" ON "business"."popost_versions"("workspace_id", "owner_namespace", "workbench", "project_id", "owner_user_id", "popost_id", "version");
CREATE UNIQUE INDEX "popost_renders_request_key" ON "business"."popost_renders"("popost_id", "request_key");
CREATE INDEX "popost_renders_scope_idx" ON "business"."popost_renders"("workspace_id", "owner_namespace", "workbench", "project_id", "owner_user_id", "popost_id", "created_at");

ALTER TABLE "business"."popost_renders"
ADD CONSTRAINT "popost_renders_version_fkey" FOREIGN KEY ("popost_id", "version") REFERENCES "business"."popost_versions"("popost_id", "version") ON DELETE CASCADE ON UPDATE CASCADE;

-- Runtime role receives DML only on the tables owned by the project module.
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."popost_projects" TO "project_app";
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."popost_versions" TO "project_app";
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."popost_renders" TO "project_app";
