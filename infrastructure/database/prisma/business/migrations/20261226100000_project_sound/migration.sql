-- CreateTable
CREATE TABLE "business"."project_sound_revisions" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "editor_revision" INTEGER NOT NULL,
    "plan_digest" TEXT NOT NULL,
    "snapshot_json" JSONB NOT NULL,
    "summary_json" JSONB NOT NULL,
    "created_by_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "project_sound_revisions_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "project_sound_revisions_workbench_check" CHECK ("workbench" = 'cy'),
    CONSTRAINT "project_sound_revisions_revision_check" CHECK ("revision" >= 0),
    CONSTRAINT "project_sound_revisions_editor_revision_check" CHECK ("editor_revision" >= 0),
    CONSTRAINT "project_sound_revisions_digest_check" CHECK (char_length("plan_digest") = 64),
    CONSTRAINT "project_sound_revisions_creator_check" CHECK (char_length("created_by_user_id") BETWEEN 1 AND 128)
);

-- CreateTable
CREATE TABLE "business"."project_sound_exports" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "revision_id" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "editor_revision" INTEGER NOT NULL,
    "plan_digest" TEXT NOT NULL,
    "output_version_id" TEXT NOT NULL,
    "output_sha256" TEXT NOT NULL,
    "output_bytes" BIGINT NOT NULL,
    "file_name" TEXT NOT NULL,
    "result_json" JSONB NOT NULL,
    "created_by_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "project_sound_exports_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "project_sound_exports_workbench_check" CHECK ("workbench" = 'cy'),
    CONSTRAINT "project_sound_exports_revision_check" CHECK ("revision" >= 0),
    CONSTRAINT "project_sound_exports_editor_revision_check" CHECK ("editor_revision" >= 0),
    CONSTRAINT "project_sound_exports_digest_check" CHECK (char_length("plan_digest") = 64),
    CONSTRAINT "project_sound_exports_output_sha256_check" CHECK (char_length("output_sha256") = 64),
    CONSTRAINT "project_sound_exports_output_bytes_check" CHECK ("output_bytes" > 0),
    CONSTRAINT "project_sound_exports_output_version_check" CHECK (char_length("output_version_id") BETWEEN 1 AND 128),
    CONSTRAINT "project_sound_exports_file_name_check" CHECK (char_length("file_name") BETWEEN 1 AND 255),
    CONSTRAINT "project_sound_exports_creator_check" CHECK (char_length("created_by_user_id") BETWEEN 1 AND 128),
    CONSTRAINT "project_sound_exports_revision_id_fkey" FOREIGN KEY ("revision_id") REFERENCES "business"."project_sound_revisions"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "project_sound_revisions_scope_revision_key"
ON "business"."project_sound_revisions"("workspace_id", "owner_namespace", "workbench", "project_id", "revision");

-- CreateIndex
CREATE INDEX "project_sound_revisions_scope_created_idx"
ON "business"."project_sound_revisions"("workspace_id", "owner_namespace", "workbench", "project_id", "created_at");

-- CreateIndex
CREATE INDEX "project_sound_exports_revision_created_idx"
ON "business"."project_sound_exports"("workspace_id", "owner_namespace", "workbench", "project_id", "revision", "created_at");

-- CreateIndex
CREATE INDEX "project_sound_exports_scope_created_idx"
ON "business"."project_sound_exports"("workspace_id", "owner_namespace", "workbench", "project_id", "created_at");

-- Runtime role receives DML only on the tables owned by the project module.
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."project_sound_revisions" TO "project_app";
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."project_sound_exports" TO "project_app";
