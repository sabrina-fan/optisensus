-- CreateTable
CREATE TABLE "business"."project_edit_annotations" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "edit_flow_id" TEXT NOT NULL,
    "target_revision" INTEGER NOT NULL,
    "target_flow_version" INTEGER NOT NULL,
    "target_snapshot_id" TEXT NOT NULL,
    "target_snapshot_digest" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "attachments_json" JSONB NOT NULL,
    "historical_only" BOOLEAN NOT NULL DEFAULT false,
    "conflict_resolution" TEXT,
    "status" TEXT NOT NULL DEFAULT 'active',
    "created_by_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by_user_id" TEXT NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "project_edit_annotations_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "project_edit_annotations_workbench_check" CHECK ("workbench" = 'cy'),
    CONSTRAINT "project_edit_annotations_target_revision_check" CHECK ("target_revision" >= 1),
    CONSTRAINT "project_edit_annotations_target_flow_version_check" CHECK ("target_flow_version" >= 1),
    CONSTRAINT "project_edit_annotations_target_snapshot_id_check" CHECK (char_length("target_snapshot_id") BETWEEN 1 AND 128),
    CONSTRAINT "project_edit_annotations_target_snapshot_digest_check" CHECK (char_length("target_snapshot_digest") = 64),
    CONSTRAINT "project_edit_annotations_body_check" CHECK (char_length("body") <= 14000),
    CONSTRAINT "project_edit_annotations_attachments_check" CHECK (jsonb_typeof("attachments_json") = 'array'),
    CONSTRAINT "project_edit_annotations_conflict_check" CHECK ("conflict_resolution" IS NULL OR "conflict_resolution" IN ('switch_to_current', 'keep_historical')),
    CONSTRAINT "project_edit_annotations_status_check" CHECK ("status" IN ('active', 'resolved', 'archived')),
    CONSTRAINT "project_edit_annotations_creator_check" CHECK (char_length("created_by_user_id") BETWEEN 1 AND 128),
    CONSTRAINT "project_edit_annotations_updater_check" CHECK (char_length("updated_by_user_id") BETWEEN 1 AND 128)
);

-- CreateTable
CREATE TABLE "business"."project_edit_revisions" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "edit_flow_id" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "parent_revision" INTEGER,
    "action" TEXT NOT NULL,
    "source_patch_id" TEXT,
    "restored_from_revision" INTEGER,
    "flow_version" INTEGER NOT NULL,
    "animation_snapshot_id" TEXT NOT NULL,
    "animation_snapshot_digest" TEXT NOT NULL,
    "template_id" TEXT NOT NULL,
    "template_version" INTEGER NOT NULL,
    "template_snapshot_hash" TEXT NOT NULL,
    "asset_id" TEXT NOT NULL,
    "asset_version_id" TEXT NOT NULL,
    "asset_sha256" TEXT NOT NULL,
    "asset_file_name" TEXT NOT NULL,
    "recipe_json" JSONB NOT NULL,
    "summary" TEXT NOT NULL,
    "created_by_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "project_edit_revisions_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "project_edit_revisions_workbench_check" CHECK ("workbench" = 'cy'),
    CONSTRAINT "project_edit_revisions_revision_check" CHECK ("revision" >= 1),
    CONSTRAINT "project_edit_revisions_parent_check" CHECK ("parent_revision" IS NULL OR "parent_revision" >= 1),
    CONSTRAINT "project_edit_revisions_action_check" CHECK ("action" IN ('initial', 'patch_apply', 'undo')),
    CONSTRAINT "project_edit_revisions_restored_check" CHECK ("restored_from_revision" IS NULL OR "restored_from_revision" >= 1),
    CONSTRAINT "project_edit_revisions_flow_version_check" CHECK ("flow_version" >= 1),
    CONSTRAINT "project_edit_revisions_snapshot_digest_check" CHECK (char_length("animation_snapshot_digest") = 64),
    CONSTRAINT "project_edit_revisions_template_version_check" CHECK ("template_version" >= 1),
    CONSTRAINT "project_edit_revisions_template_hash_check" CHECK (char_length("template_snapshot_hash") = 64),
    CONSTRAINT "project_edit_revisions_asset_sha_check" CHECK (char_length("asset_sha256") = 64),
    CONSTRAINT "project_edit_revisions_recipe_check" CHECK (jsonb_typeof("recipe_json") = 'object'),
    CONSTRAINT "project_edit_revisions_summary_check" CHECK (char_length("summary") BETWEEN 1 AND 500),
    CONSTRAINT "project_edit_revisions_creator_check" CHECK (char_length("created_by_user_id") BETWEEN 1 AND 128)
);

-- CreateTable
CREATE TABLE "business"."project_edit_patches" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "edit_flow_id" TEXT NOT NULL,
    "base_revision" INTEGER NOT NULL,
    "base_flow_version" INTEGER NOT NULL,
    "base_snapshot_id" TEXT NOT NULL,
    "base_snapshot_digest" TEXT NOT NULL,
    "template_id" TEXT NOT NULL,
    "template_version" INTEGER NOT NULL,
    "template_snapshot_hash" TEXT NOT NULL,
    "prompt" TEXT NOT NULL,
    "annotation_ids_json" JSONB NOT NULL,
    "idempotency_key" TEXT NOT NULL,
    "model_profile_key" TEXT NOT NULL,
    "model_invocation_json" JSONB NOT NULL,
    "operations_json" JSONB NOT NULL,
    "diff_json" JSONB NOT NULL,
    "preview_snapshot_json" JSONB NOT NULL,
    "summary" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'preview',
    "decision_reason" TEXT,
    "applied_revision" INTEGER,
    "applied_flow_version" INTEGER,
    "applied_snapshot_id" TEXT,
    "created_by_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decided_by_user_id" TEXT,
    "decided_at" TIMESTAMP(3),
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "project_edit_patches_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "project_edit_patches_workbench_check" CHECK ("workbench" = 'cy'),
    CONSTRAINT "project_edit_patches_base_revision_check" CHECK ("base_revision" >= 1),
    CONSTRAINT "project_edit_patches_base_flow_version_check" CHECK ("base_flow_version" >= 1),
    CONSTRAINT "project_edit_patches_base_snapshot_digest_check" CHECK (char_length("base_snapshot_digest") = 64),
    CONSTRAINT "project_edit_patches_template_version_check" CHECK ("template_version" >= 1),
    CONSTRAINT "project_edit_patches_template_hash_check" CHECK (char_length("template_snapshot_hash") = 64),
    CONSTRAINT "project_edit_patches_prompt_check" CHECK (char_length("prompt") BETWEEN 1 AND 4000),
    CONSTRAINT "project_edit_patches_annotations_check" CHECK (jsonb_typeof("annotation_ids_json") = 'array'),
    CONSTRAINT "project_edit_patches_idempotency_check" CHECK (char_length("idempotency_key") BETWEEN 1 AND 128),
    CONSTRAINT "project_edit_patches_invocation_check" CHECK (jsonb_typeof("model_invocation_json") = 'object'),
    CONSTRAINT "project_edit_patches_operations_check" CHECK (jsonb_typeof("operations_json") = 'array'),
    CONSTRAINT "project_edit_patches_diff_check" CHECK (jsonb_typeof("diff_json") = 'array'),
    CONSTRAINT "project_edit_patches_preview_check" CHECK (jsonb_typeof("preview_snapshot_json") = 'object'),
    CONSTRAINT "project_edit_patches_summary_check" CHECK (char_length("summary") BETWEEN 1 AND 500),
    CONSTRAINT "project_edit_patches_status_check" CHECK ("status" IN ('preview', 'applied', 'rejected', 'superseded')),
    CONSTRAINT "project_edit_patches_reason_check" CHECK ("decision_reason" IS NULL OR char_length("decision_reason") BETWEEN 1 AND 500),
    CONSTRAINT "project_edit_patches_applied_revision_check" CHECK ("applied_revision" IS NULL OR "applied_revision" >= 1),
    CONSTRAINT "project_edit_patches_applied_flow_version_check" CHECK ("applied_flow_version" IS NULL OR "applied_flow_version" >= 1),
    CONSTRAINT "project_edit_patches_creator_check" CHECK (char_length("created_by_user_id") BETWEEN 1 AND 128),
    CONSTRAINT "project_edit_patches_decider_check" CHECK ("decided_by_user_id" IS NULL OR char_length("decided_by_user_id") BETWEEN 1 AND 128)
);

-- CreateIndex
CREATE INDEX "project_edit_annotations_flow_created_idx"
ON "business"."project_edit_annotations"("edit_flow_id", "created_at", "id");

-- CreateIndex
CREATE INDEX "project_edit_annotations_scope_created_idx"
ON "business"."project_edit_annotations"("workspace_id", "owner_namespace", "workbench", "project_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "project_edit_revisions_flow_revision_key"
ON "business"."project_edit_revisions"("edit_flow_id", "revision");

-- CreateIndex
CREATE INDEX "project_edit_revisions_scope_created_idx"
ON "business"."project_edit_revisions"("workspace_id", "owner_namespace", "workbench", "project_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "project_edit_patches_flow_idempotency_key"
ON "business"."project_edit_patches"("edit_flow_id", "idempotency_key");

-- CreateIndex
CREATE INDEX "project_edit_patches_flow_created_idx"
ON "business"."project_edit_patches"("edit_flow_id", "created_at", "id");

-- CreateIndex
CREATE INDEX "project_edit_patches_scope_created_idx"
ON "business"."project_edit_patches"("workspace_id", "owner_namespace", "workbench", "project_id", "created_at");

-- AddForeignKey
ALTER TABLE "business"."project_edit_annotations"
ADD CONSTRAINT "project_edit_annotations_edit_flow_id_fkey"
FOREIGN KEY ("edit_flow_id") REFERENCES "business"."project_edit_approval_flows"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "business"."project_edit_revisions"
ADD CONSTRAINT "project_edit_revisions_edit_flow_id_fkey"
FOREIGN KEY ("edit_flow_id") REFERENCES "business"."project_edit_approval_flows"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "business"."project_edit_patches"
ADD CONSTRAINT "project_edit_patches_edit_flow_id_fkey"
FOREIGN KEY ("edit_flow_id") REFERENCES "business"."project_edit_approval_flows"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Runtime role receives DML only on the tables owned by the project module.
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."project_edit_annotations" TO "project_app";
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."project_edit_revisions" TO "project_app";
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."project_edit_patches" TO "project_app";
