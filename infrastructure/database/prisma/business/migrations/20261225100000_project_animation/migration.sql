-- CreateTable
CREATE TABLE "business"."project_animation_snapshots" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "snapshot_digest" TEXT NOT NULL,
    "snapshot_json" JSONB NOT NULL,
    "created_by_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "project_animation_snapshots_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "project_animation_snapshots_workbench_check" CHECK ("workbench" = 'cy'),
    CONSTRAINT "project_animation_snapshots_digest_check" CHECK (char_length("snapshot_digest") = 64),
    CONSTRAINT "project_animation_snapshots_creator_check" CHECK (char_length("created_by_user_id") BETWEEN 1 AND 128)
);

-- CreateTable
CREATE TABLE "business"."project_animation_renders" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "snapshot_id" TEXT NOT NULL,
    "snapshot_digest" TEXT NOT NULL,
    "mode" TEXT NOT NULL,
    "recipe_digest" TEXT NOT NULL,
    "output_version_id" TEXT NOT NULL,
    "output_sha256" TEXT NOT NULL,
    "output_bytes" BIGINT NOT NULL,
    "file_name" TEXT NOT NULL,
    "result_json" JSONB NOT NULL,
    "created_by_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "project_animation_renders_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "project_animation_renders_workbench_check" CHECK ("workbench" = 'cy'),
    CONSTRAINT "project_animation_renders_mode_check" CHECK ("mode" IN ('preview', 'final')),
    CONSTRAINT "project_animation_renders_snapshot_digest_check" CHECK (char_length("snapshot_digest") = 64),
    CONSTRAINT "project_animation_renders_recipe_digest_check" CHECK (char_length("recipe_digest") = 64),
    CONSTRAINT "project_animation_renders_output_sha256_check" CHECK (char_length("output_sha256") = 64),
    CONSTRAINT "project_animation_renders_output_bytes_check" CHECK ("output_bytes" > 0),
    CONSTRAINT "project_animation_renders_output_version_check" CHECK (char_length("output_version_id") BETWEEN 1 AND 128),
    CONSTRAINT "project_animation_renders_file_name_check" CHECK (char_length("file_name") BETWEEN 1 AND 255),
    CONSTRAINT "project_animation_renders_creator_check" CHECK (char_length("created_by_user_id") BETWEEN 1 AND 128),
    CONSTRAINT "project_animation_renders_snapshot_id_fkey" FOREIGN KEY ("snapshot_id") REFERENCES "business"."project_animation_snapshots"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "project_animation_snapshots_scope_created_idx"
ON "business"."project_animation_snapshots"("workspace_id", "owner_namespace", "workbench", "project_id", "created_at");

-- CreateIndex
CREATE INDEX "project_animation_renders_snapshot_created_idx"
ON "business"."project_animation_renders"("workspace_id", "owner_namespace", "workbench", "project_id", "snapshot_id", "created_at");

-- CreateIndex
CREATE INDEX "project_animation_renders_scope_created_idx"
ON "business"."project_animation_renders"("workspace_id", "owner_namespace", "workbench", "project_id", "created_at");

-- Runtime role receives DML only on the tables owned by the project module.
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."project_animation_snapshots" TO "project_app";
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."project_animation_renders" TO "project_app";
