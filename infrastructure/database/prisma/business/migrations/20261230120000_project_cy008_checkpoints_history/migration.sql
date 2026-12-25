-- CreateTable
CREATE TABLE "business"."project_edit_approval_checkpoints" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "flow_id" TEXT NOT NULL,
    "flow_version" INTEGER NOT NULL,
    "stage" TEXT NOT NULL,
    "target_stage" TEXT NOT NULL,
    "selection_json" JSONB,
    "state_digest" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "created_by_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "consumed_by_user_id" TEXT,
    "consumed_at" TIMESTAMP(3),
    "consumed_flow_version" INTEGER,
    "resume_count" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "project_edit_approval_checkpoints_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "project_edit_approval_checkpoints_workbench_check" CHECK ("workbench" = 'cy'),
    CONSTRAINT "project_edit_approval_checkpoints_flow_version_check" CHECK ("flow_version" >= 1),
    CONSTRAINT "project_edit_approval_checkpoints_stage_check" CHECK ("stage" IN ('screenshots', 'sample', 'final')),
    CONSTRAINT "project_edit_approval_checkpoints_target_stage_check" CHECK ("target_stage" IN ('screenshots', 'sample', 'final')),
    CONSTRAINT "project_edit_approval_checkpoints_selection_check" CHECK ("selection_json" IS NULL OR jsonb_typeof("selection_json") = 'object'),
    CONSTRAINT "project_edit_approval_checkpoints_digest_check" CHECK (char_length("state_digest") = 64),
    CONSTRAINT "project_edit_approval_checkpoints_status_check" CHECK ("status" IN ('active', 'consumed', 'superseded')),
    CONSTRAINT "project_edit_approval_checkpoints_creator_check" CHECK (char_length("created_by_user_id") BETWEEN 1 AND 128),
    CONSTRAINT "project_edit_approval_checkpoints_consumer_check" CHECK ("consumed_by_user_id" IS NULL OR char_length("consumed_by_user_id") BETWEEN 1 AND 128),
    CONSTRAINT "project_edit_approval_checkpoints_consumed_version_check" CHECK ("consumed_flow_version" IS NULL OR "consumed_flow_version" >= 1),
    CONSTRAINT "project_edit_approval_checkpoints_resume_count_check" CHECK ("resume_count" >= 0)
);

-- CreateTable
CREATE TABLE "business"."project_history_versions" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "version_no" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "style_name" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "file_name" TEXT NOT NULL,
    "source_edit_id" TEXT NOT NULL,
    "source_flow_version" INTEGER NOT NULL,
    "source_approval_id" TEXT,
    "render_id" TEXT NOT NULL,
    "output_version_id" TEXT NOT NULL,
    "output_sha256" TEXT NOT NULL,
    "output_bytes" BIGINT NOT NULL,
    "width" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "fps" INTEGER NOT NULL,
    "frames" INTEGER NOT NULL,
    "duration_seconds" DOUBLE PRECISION NOT NULL,
    "deleted_at" TIMESTAMP(3),
    "deleted_by_user_id" TEXT,
    "expires_at" TIMESTAMP(3),
    "restored_at" TIMESTAMP(3),
    "restored_by_user_id" TEXT,
    "purged_at" TIMESTAMP(3),
    "purged_by_user_id" TEXT,
    "created_by_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "project_history_versions_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "project_history_versions_workbench_check" CHECK ("workbench" = 'cy'),
    CONSTRAINT "project_history_versions_version_no_check" CHECK ("version_no" >= 1),
    CONSTRAINT "project_history_versions_title_check" CHECK (char_length("title") BETWEEN 1 AND 160),
    CONSTRAINT "project_history_versions_style_check" CHECK (char_length("style_name") BETWEEN 1 AND 160),
    CONSTRAINT "project_history_versions_category_check" CHECK (char_length("category") BETWEEN 1 AND 80),
    CONSTRAINT "project_history_versions_file_name_check" CHECK (char_length("file_name") BETWEEN 1 AND 128),
    CONSTRAINT "project_history_versions_source_edit_check" CHECK (char_length("source_edit_id") BETWEEN 1 AND 128),
    CONSTRAINT "project_history_versions_source_flow_version_check" CHECK ("source_flow_version" >= 1),
    CONSTRAINT "project_history_versions_source_approval_check" CHECK ("source_approval_id" IS NULL OR char_length("source_approval_id") BETWEEN 1 AND 128),
    CONSTRAINT "project_history_versions_render_check" CHECK (char_length("render_id") BETWEEN 1 AND 128),
    CONSTRAINT "project_history_versions_output_version_check" CHECK (char_length("output_version_id") BETWEEN 1 AND 128),
    CONSTRAINT "project_history_versions_output_sha256_check" CHECK (char_length("output_sha256") = 64),
    CONSTRAINT "project_history_versions_output_bytes_check" CHECK ("output_bytes" >= 0),
    CONSTRAINT "project_history_versions_dimensions_check" CHECK ("width" >= 1 AND "height" >= 1 AND "fps" >= 1 AND "frames" >= 1),
    CONSTRAINT "project_history_versions_duration_check" CHECK ("duration_seconds" >= 0),
    CONSTRAINT "project_history_versions_expiry_pair_check" CHECK (("deleted_at" IS NULL AND "expires_at" IS NULL) OR ("deleted_at" IS NOT NULL AND "expires_at" IS NOT NULL)),
    CONSTRAINT "project_history_versions_purge_check" CHECK ("purged_at" IS NULL OR "deleted_at" IS NOT NULL),
    CONSTRAINT "project_history_versions_creator_check" CHECK (char_length("created_by_user_id") BETWEEN 1 AND 128)
);

-- CreateTable
CREATE TABLE "business"."project_history_references" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "history_id" TEXT NOT NULL,
    "holder_id" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "created_by_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "released_by_user_id" TEXT,
    "released_at" TIMESTAMP(3),
    CONSTRAINT "project_history_references_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "project_history_references_workbench_check" CHECK ("workbench" = 'cy'),
    CONSTRAINT "project_history_references_holder_check" CHECK (char_length("holder_id") BETWEEN 1 AND 256),
    CONSTRAINT "project_history_references_state_check" CHECK ("state" IN ('active', 'released')),
    CONSTRAINT "project_history_references_creator_check" CHECK (char_length("created_by_user_id") BETWEEN 1 AND 128),
    CONSTRAINT "project_history_references_release_check" CHECK (("state" = 'active' AND "released_at" IS NULL) OR ("state" = 'released' AND "released_at" IS NOT NULL))
);

-- CreateTable
CREATE TABLE "business"."project_history_access_grants" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "history_id" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "revoked_at" TIMESTAMP(3),
    "revoked_by_user_id" TEXT,
    "revoke_reason" TEXT,
    "created_by_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "project_history_access_grants_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "project_history_access_grants_workbench_check" CHECK ("workbench" = 'cy'),
    CONSTRAINT "project_history_access_grants_purpose_check" CHECK ("purpose" IN ('preview', 'download')),
    CONSTRAINT "project_history_access_grants_creator_check" CHECK (char_length("created_by_user_id") BETWEEN 1 AND 128),
    CONSTRAINT "project_history_access_grants_revoke_check" CHECK (("revoked_at" IS NULL AND "revoked_by_user_id" IS NULL) OR ("revoked_at" IS NOT NULL AND "revoked_by_user_id" IS NOT NULL))
);

-- CreateIndex
CREATE INDEX "project_edit_approval_checkpoints_flow_created_idx"
ON "business"."project_edit_approval_checkpoints"("flow_id", "created_at", "id");

-- CreateIndex
CREATE INDEX "project_edit_approval_checkpoints_scope_status_idx"
ON "business"."project_edit_approval_checkpoints"("workspace_id", "owner_namespace", "workbench", "project_id", "flow_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "project_history_versions_source_key"
ON "business"."project_history_versions"("workspace_id", "owner_namespace", "workbench", "project_id", "source_edit_id", "render_id");

-- CreateIndex
CREATE UNIQUE INDEX "project_history_versions_version_key"
ON "business"."project_history_versions"("workspace_id", "owner_namespace", "workbench", "project_id", "version_no");

-- CreateIndex
CREATE INDEX "project_history_versions_scope_deleted_created_idx"
ON "business"."project_history_versions"("workspace_id", "owner_namespace", "workbench", "project_id", "deleted_at", "created_at");

-- CreateIndex
CREATE INDEX "project_history_versions_scope_expires_idx"
ON "business"."project_history_versions"("workspace_id", "owner_namespace", "workbench", "project_id", "expires_at");

-- CreateIndex
CREATE INDEX "project_history_references_history_state_idx"
ON "business"."project_history_references"("history_id", "state");

-- CreateIndex
CREATE INDEX "project_history_references_scope_history_idx"
ON "business"."project_history_references"("workspace_id", "owner_namespace", "workbench", "project_id", "history_id");

-- CreateIndex
CREATE INDEX "project_history_access_grants_history_revoked_idx"
ON "business"."project_history_access_grants"("history_id", "revoked_at");

-- CreateIndex
CREATE INDEX "project_history_access_grants_scope_history_idx"
ON "business"."project_history_access_grants"("workspace_id", "owner_namespace", "workbench", "project_id", "history_id");

-- AddForeignKey
ALTER TABLE "business"."project_edit_approval_checkpoints"
ADD CONSTRAINT "project_edit_approval_checkpoints_flow_id_fkey"
FOREIGN KEY ("flow_id") REFERENCES "business"."project_edit_approval_flows"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "business"."project_history_references"
ADD CONSTRAINT "project_history_references_history_id_fkey"
FOREIGN KEY ("history_id") REFERENCES "business"."project_history_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "business"."project_history_access_grants"
ADD CONSTRAINT "project_history_access_grants_history_id_fkey"
FOREIGN KEY ("history_id") REFERENCES "business"."project_history_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Runtime role receives DML only on the tables owned by the project module.
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."project_edit_approval_checkpoints" TO "project_app";
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."project_history_versions" TO "project_app";
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."project_history_references" TO "project_app";
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."project_history_access_grants" TO "project_app";
