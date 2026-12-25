-- CreateTable
CREATE TABLE "business"."script_video_copies" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "owner_user_id" TEXT NOT NULL,
    "request_key" TEXT NOT NULL,
    "request_hash" TEXT NOT NULL,
    "source_example_id" TEXT,
    "name" TEXT NOT NULL,
    "latest_version" INTEGER NOT NULL DEFAULT 1,
    "created_by_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "script_video_copies_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "script_video_copies_workbench_check" CHECK ("workbench" = 'ic'),
    CONSTRAINT "script_video_copies_request_hash_check" CHECK (char_length("request_hash") = 64),
    CONSTRAINT "script_video_copies_request_key_check" CHECK (char_length("request_key") BETWEEN 1 AND 128),
    CONSTRAINT "script_video_copies_name_check" CHECK (char_length("name") BETWEEN 1 AND 60),
    CONSTRAINT "script_video_copies_owner_check" CHECK (char_length("owner_user_id") BETWEEN 1 AND 128),
    CONSTRAINT "script_video_copies_version_check" CHECK ("latest_version" >= 1),
    CONSTRAINT "script_video_copies_creator_check" CHECK (char_length("created_by_user_id") BETWEEN 1 AND 128)
);

-- CreateTable
CREATE TABLE "business"."script_video_versions" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "owner_user_id" TEXT NOT NULL,
    "copy_id" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "source_example_id" TEXT,
    "snapshot_json" JSONB NOT NULL,
    "snapshot_digest" TEXT NOT NULL,
    "created_by_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "script_video_versions_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "script_video_versions_workbench_check" CHECK ("workbench" = 'ic'),
    CONSTRAINT "script_video_versions_version_check" CHECK ("version" >= 1),
    CONSTRAINT "script_video_versions_digest_check" CHECK (char_length("snapshot_digest") = 64),
    CONSTRAINT "script_video_versions_name_check" CHECK (char_length("name") BETWEEN 1 AND 60),
    CONSTRAINT "script_video_versions_creator_check" CHECK (char_length("created_by_user_id") BETWEEN 1 AND 128),
    CONSTRAINT "script_video_versions_copy_id_fkey" FOREIGN KEY ("copy_id") REFERENCES "business"."script_video_copies"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "business"."script_video_tasks" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "owner_user_id" TEXT NOT NULL,
    "copy_id" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "item_key" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "attempt" INTEGER NOT NULL DEFAULT 1,
    "profile_key" TEXT NOT NULL,
    "request_key" TEXT NOT NULL,
    "invocation_id" TEXT,
    "result_json" JSONB NOT NULL,
    "error_code" TEXT,
    "error_message" TEXT,
    "created_by_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "script_video_tasks_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "script_video_tasks_workbench_check" CHECK ("workbench" = 'ic'),
    CONSTRAINT "script_video_tasks_kind_check" CHECK ("kind" IN ('storyboard', 'video')),
    CONSTRAINT "script_video_tasks_status_check" CHECK ("status" IN ('pending', 'succeeded', 'failed')),
    CONSTRAINT "script_video_tasks_attempt_check" CHECK ("attempt" >= 1),
    CONSTRAINT "script_video_tasks_profile_check" CHECK (char_length("profile_key") BETWEEN 1 AND 128)
);

-- CreateTable
CREATE TABLE "business"."script_video_renders" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "owner_user_id" TEXT NOT NULL,
    "copy_id" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "request_key" TEXT NOT NULL,
    "request_hash" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "attempt" INTEGER NOT NULL DEFAULT 1,
    "title" TEXT NOT NULL,
    "recipe_digest" TEXT NOT NULL,
    "output_version_id" TEXT,
    "output_sha256" TEXT,
    "output_bytes" BIGINT,
    "file_name" TEXT,
    "manifest_json" JSONB NOT NULL,
    "archive_id" TEXT,
    "error_code" TEXT,
    "error_message" TEXT,
    "created_by_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "script_video_renders_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "script_video_renders_workbench_check" CHECK ("workbench" = 'ic'),
    CONSTRAINT "script_video_renders_status_check" CHECK ("status" IN ('pending', 'succeeded', 'failed')),
    CONSTRAINT "script_video_renders_attempt_check" CHECK ("attempt" >= 1),
    CONSTRAINT "script_video_renders_request_hash_check" CHECK (char_length("request_hash") = 64),
    CONSTRAINT "script_video_renders_recipe_digest_check" CHECK (char_length("recipe_digest") = 64),
    CONSTRAINT "script_video_renders_title_check" CHECK (char_length("title") BETWEEN 1 AND 60)
);

-- CreateIndex
CREATE UNIQUE INDEX "script_video_copies_request_key" ON "business"."script_video_copies"("workspace_id", "owner_namespace", "workbench", "project_id", "owner_user_id", "request_key");
CREATE INDEX "script_video_copies_owner_updated_idx" ON "business"."script_video_copies"("workspace_id", "owner_namespace", "workbench", "project_id", "owner_user_id", "updated_at");
CREATE UNIQUE INDEX "script_video_versions_copy_version" ON "business"."script_video_versions"("copy_id", "version");
CREATE INDEX "script_video_versions_scope_idx" ON "business"."script_video_versions"("workspace_id", "owner_namespace", "workbench", "project_id", "owner_user_id", "copy_id", "version");
CREATE UNIQUE INDEX "script_video_tasks_item" ON "business"."script_video_tasks"("copy_id", "version", "kind", "item_key");
CREATE INDEX "script_video_tasks_scope_idx" ON "business"."script_video_tasks"("workspace_id", "owner_namespace", "workbench", "project_id", "owner_user_id", "copy_id", "version");
CREATE UNIQUE INDEX "script_video_renders_request_key" ON "business"."script_video_renders"("copy_id", "request_key");
CREATE INDEX "script_video_renders_scope_idx" ON "business"."script_video_renders"("workspace_id", "owner_namespace", "workbench", "project_id", "owner_user_id", "copy_id", "created_at");

ALTER TABLE "business"."script_video_tasks"
ADD CONSTRAINT "script_video_tasks_item_fkey" FOREIGN KEY ("copy_id", "version") REFERENCES "business"."script_video_versions"("copy_id", "version") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "business"."script_video_renders"
ADD CONSTRAINT "script_video_renders_render_fkey" FOREIGN KEY ("copy_id", "version") REFERENCES "business"."script_video_versions"("copy_id", "version") ON DELETE CASCADE ON UPDATE CASCADE;

-- Runtime role receives DML only on the tables owned by the project module.
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."script_video_copies" TO "project_app";
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."script_video_versions" TO "project_app";
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."script_video_tasks" TO "project_app";
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."script_video_renders" TO "project_app";
