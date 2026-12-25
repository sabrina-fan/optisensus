-- CreateTable
CREATE TABLE "business"."project_edit_approval_flows" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "animation_snapshot_id" TEXT NOT NULL,
    "animation_snapshot_digest" TEXT NOT NULL,
    "proposal_id" TEXT NOT NULL,
    "proposal_revision" INTEGER NOT NULL,
    "proposal_binding_key" TEXT NOT NULL,
    "screenshot_mode" TEXT NOT NULL,
    "stage" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "state_json" JSONB NOT NULL,
    "created_by_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by_user_id" TEXT NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "project_edit_approval_flows_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "project_edit_approval_flows_workbench_check" CHECK ("workbench" = 'cy'),
    CONSTRAINT "project_edit_approval_flows_snapshot_id_check" CHECK (char_length("animation_snapshot_id") BETWEEN 1 AND 128),
    CONSTRAINT "project_edit_approval_flows_snapshot_digest_check" CHECK (char_length("animation_snapshot_digest") = 64),
    CONSTRAINT "project_edit_approval_flows_proposal_id_check" CHECK (char_length("proposal_id") BETWEEN 1 AND 128),
    CONSTRAINT "project_edit_approval_flows_proposal_revision_check" CHECK ("proposal_revision" >= 1),
    CONSTRAINT "project_edit_approval_flows_binding_key_check" CHECK (char_length("proposal_binding_key") = 64),
    CONSTRAINT "project_edit_approval_flows_mode_check" CHECK ("screenshot_mode" IN ('layouts', 'reference')),
    CONSTRAINT "project_edit_approval_flows_stage_check" CHECK ("stage" IN ('screenshots', 'sample', 'final')),
    CONSTRAINT "project_edit_approval_flows_version_check" CHECK ("version" >= 1),
    CONSTRAINT "project_edit_approval_flows_state_check" CHECK (jsonb_typeof("state_json") = 'object'),
    CONSTRAINT "project_edit_approval_flows_creator_check" CHECK (char_length("created_by_user_id") BETWEEN 1 AND 128),
    CONSTRAINT "project_edit_approval_flows_updater_check" CHECK (char_length("updated_by_user_id") BETWEEN 1 AND 128)
);

-- CreateTable
CREATE TABLE "business"."project_edit_approval_events" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "flow_id" TEXT NOT NULL,
    "flow_version" INTEGER NOT NULL,
    "stage" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "outcome" TEXT NOT NULL,
    "actor_user_id" TEXT NOT NULL,
    "reason" TEXT,
    "snapshot_digest" TEXT,
    "sample_render_id" TEXT,
    "final_render_id" TEXT,
    "detail_json" JSONB NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "project_edit_approval_events_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "project_edit_approval_events_workbench_check" CHECK ("workbench" = 'cy'),
    CONSTRAINT "project_edit_approval_events_flow_version_check" CHECK ("flow_version" >= 1),
    CONSTRAINT "project_edit_approval_events_stage_check" CHECK ("stage" IN ('flow', 'screenshots', 'sample', 'final')),
    CONSTRAINT "project_edit_approval_events_action_check" CHECK ("action" IN ('create', 'rechoose', 'revise', 'approve', 'reject', 'revoke')),
    CONSTRAINT "project_edit_approval_events_outcome_check" CHECK ("outcome" IN ('recorded', 'approved', 'rejected', 'revoked')),
    CONSTRAINT "project_edit_approval_events_actor_check" CHECK (char_length("actor_user_id") BETWEEN 1 AND 128),
    CONSTRAINT "project_edit_approval_events_reason_check" CHECK ("reason" IS NULL OR char_length("reason") BETWEEN 1 AND 500),
    CONSTRAINT "project_edit_approval_events_snapshot_digest_check" CHECK ("snapshot_digest" IS NULL OR char_length("snapshot_digest") = 64),
    CONSTRAINT "project_edit_approval_events_sample_render_check" CHECK ("sample_render_id" IS NULL OR char_length("sample_render_id") BETWEEN 1 AND 128),
    CONSTRAINT "project_edit_approval_events_final_render_check" CHECK ("final_render_id" IS NULL OR char_length("final_render_id") BETWEEN 1 AND 128),
    CONSTRAINT "project_edit_approval_events_detail_check" CHECK (jsonb_typeof("detail_json") = 'object')
);

-- CreateIndex
CREATE INDEX "project_edit_approval_flows_scope_created_idx"
ON "business"."project_edit_approval_flows"("workspace_id", "owner_namespace", "workbench", "project_id", "created_at");

-- CreateIndex
CREATE INDEX "project_edit_approval_events_flow_created_idx"
ON "business"."project_edit_approval_events"("flow_id", "created_at", "id");

-- CreateIndex
CREATE INDEX "project_edit_approval_events_scope_created_idx"
ON "business"."project_edit_approval_events"("workspace_id", "owner_namespace", "workbench", "project_id", "created_at");

-- AddForeignKey
ALTER TABLE "business"."project_edit_approval_events"
ADD CONSTRAINT "project_edit_approval_events_flow_id_fkey"
FOREIGN KEY ("flow_id") REFERENCES "business"."project_edit_approval_flows"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Runtime role receives DML only on the tables owned by the project module.
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."project_edit_approval_flows" TO "project_app";
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."project_edit_approval_events" TO "project_app";
