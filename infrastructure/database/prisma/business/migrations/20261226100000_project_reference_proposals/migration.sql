-- CreateTable
CREATE TABLE "business"."project_reference_analyses" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "request_key" TEXT NOT NULL,
    "binding_key" TEXT NOT NULL,
    "source_json" JSONB NOT NULL,
    "interval_start" DOUBLE PRECISION NOT NULL,
    "interval_end" DOUBLE PRECISION NOT NULL,
    "probe_json" JSONB NOT NULL,
    "frames_json" JSONB NOT NULL,
    "created_by_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "project_reference_analyses_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "project_reference_analyses_workbench_check" CHECK ("workbench" = 'cy'),
    CONSTRAINT "project_reference_analyses_request_key_check" CHECK (char_length("request_key") BETWEEN 1 AND 128),
    CONSTRAINT "project_reference_analyses_binding_key_check" CHECK (char_length("binding_key") = 64),
    CONSTRAINT "project_reference_analyses_interval_check" CHECK ("interval_start" >= 0 AND "interval_end" > "interval_start"),
    CONSTRAINT "project_reference_analyses_source_check" CHECK (jsonb_typeof("source_json") = 'object'),
    CONSTRAINT "project_reference_analyses_probe_check" CHECK (jsonb_typeof("probe_json") = 'object'),
    CONSTRAINT "project_reference_analyses_frames_check" CHECK (jsonb_typeof("frames_json") = 'array'),
    CONSTRAINT "project_reference_analyses_creator_check" CHECK (char_length("created_by_user_id") BETWEEN 1 AND 128)
);

-- CreateTable
CREATE TABLE "business"."project_style_proposals" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "analysis_id" TEXT,
    "binding_key" TEXT NOT NULL,
    "request_key" TEXT NOT NULL,
    "source_json" JSONB NOT NULL,
    "profile_key" TEXT,
    "model_invocation_json" JSONB NOT NULL,
    "content_json" JSONB NOT NULL,
    "original_content_json" JSONB NOT NULL,
    "history_json" JSONB NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "edited_by_user_id" TEXT,
    "created_by_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "project_style_proposals_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "project_style_proposals_workbench_check" CHECK ("workbench" = 'cy'),
    CONSTRAINT "project_style_proposals_kind_check" CHECK ("kind" IN ('reference', 'layouts')),
    CONSTRAINT "project_style_proposals_binding_key_check" CHECK (char_length("binding_key") = 64),
    CONSTRAINT "project_style_proposals_request_key_check" CHECK (char_length("request_key") BETWEEN 1 AND 128),
    CONSTRAINT "project_style_proposals_revision_check" CHECK ("revision" >= 1),
    CONSTRAINT "project_style_proposals_source_check" CHECK (jsonb_typeof("source_json") = 'object'),
    CONSTRAINT "project_style_proposals_invocation_check" CHECK (jsonb_typeof("model_invocation_json") = 'object'),
    CONSTRAINT "project_style_proposals_content_check" CHECK (jsonb_typeof("content_json") = 'object'),
    CONSTRAINT "project_style_proposals_original_check" CHECK (jsonb_typeof("original_content_json") = 'object'),
    CONSTRAINT "project_style_proposals_history_check" CHECK (jsonb_typeof("history_json") = 'array'),
    CONSTRAINT "project_style_proposals_creator_check" CHECK (char_length("created_by_user_id") BETWEEN 1 AND 128)
);

-- CreateTable
CREATE TABLE "business"."project_reference_states" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "binding_key" TEXT NOT NULL,
    "state_json" JSONB NOT NULL,
    "active_proposal_id" TEXT,
    "updated_by_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "project_reference_states_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "project_reference_states_workbench_check" CHECK ("workbench" = 'cy'),
    CONSTRAINT "project_reference_states_kind_check" CHECK ("kind" IN ('no-reference', 'reference')),
    CONSTRAINT "project_reference_states_binding_key_check" CHECK (char_length("binding_key") = 64),
    CONSTRAINT "project_reference_states_state_check" CHECK (jsonb_typeof("state_json") = 'object'),
    CONSTRAINT "project_reference_states_actor_check" CHECK (char_length("updated_by_user_id") BETWEEN 1 AND 128)
);

-- CreateIndex
CREATE UNIQUE INDEX "project_reference_analyses_request_key"
ON "business"."project_reference_analyses"("workspace_id", "owner_namespace", "workbench", "project_id", "request_key");

-- CreateIndex
CREATE INDEX "project_reference_analyses_scope_created_idx"
ON "business"."project_reference_analyses"("workspace_id", "owner_namespace", "workbench", "project_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "project_style_proposals_request_key"
ON "business"."project_style_proposals"("workspace_id", "owner_namespace", "workbench", "project_id", "request_key");

-- CreateIndex
CREATE INDEX "project_style_proposals_scope_created_idx"
ON "business"."project_style_proposals"("workspace_id", "owner_namespace", "workbench", "project_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "project_reference_states_scope_key"
ON "business"."project_reference_states"("workspace_id", "owner_namespace", "workbench", "project_id");

-- Runtime role receives DML only on the tables owned by the project module.
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."project_reference_analyses" TO "project_app";
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."project_style_proposals" TO "project_app";
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."project_reference_states" TO "project_app";
