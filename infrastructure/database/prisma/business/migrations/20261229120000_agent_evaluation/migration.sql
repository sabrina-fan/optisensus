-- CreateTable
CREATE TABLE "business"."agent_evaluation_batches" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "profile_key" TEXT NOT NULL,
    "parameters" JSONB NOT NULL,
    "allowed_tools" JSONB NOT NULL,
    "allowed_node_ids" JSONB NOT NULL,
    "export_approved" BOOLEAN NOT NULL DEFAULT false,
    "case_count" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "agent_evaluation_batches_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "agent_evaluation_batches_workbench_check" CHECK ("workbench" = 'ic'),
    CONSTRAINT "agent_evaluation_batches_user_check" CHECK (char_length("user_id") BETWEEN 1 AND 128),
    CONSTRAINT "agent_evaluation_batches_name_check" CHECK (char_length("name") BETWEEN 1 AND 200),
    CONSTRAINT "agent_evaluation_batches_purpose_check" CHECK (char_length("purpose") BETWEEN 1 AND 64),
    CONSTRAINT "agent_evaluation_batches_profile_check" CHECK (char_length("profile_key") BETWEEN 1 AND 128),
    CONSTRAINT "agent_evaluation_batches_parameters_check" CHECK (jsonb_typeof("parameters") = 'object'),
    CONSTRAINT "agent_evaluation_batches_tools_check" CHECK (jsonb_typeof("allowed_tools") = 'array'),
    CONSTRAINT "agent_evaluation_batches_nodes_check" CHECK (jsonb_typeof("allowed_node_ids") = 'array'),
    CONSTRAINT "agent_evaluation_batches_case_count_check" CHECK ("case_count" BETWEEN 1 AND 50)
);

-- CreateTable
CREATE TABLE "business"."agent_evaluation_cases" (
    "id" TEXT NOT NULL,
    "batch_id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "case_key" TEXT NOT NULL,
    "messages" JSONB NOT NULL,
    "criteria" TEXT,
    "document" JSONB,
    "content_approved" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "agent_evaluation_cases_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "agent_evaluation_cases_batch_key" UNIQUE ("batch_id", "case_key"),
    CONSTRAINT "agent_evaluation_cases_workbench_check" CHECK ("workbench" = 'ic'),
    CONSTRAINT "agent_evaluation_cases_user_check" CHECK (char_length("user_id") BETWEEN 1 AND 128),
    CONSTRAINT "agent_evaluation_cases_key_check" CHECK (char_length("case_key") BETWEEN 1 AND 128),
    CONSTRAINT "agent_evaluation_cases_messages_check" CHECK (jsonb_typeof("messages") = 'array'),
    CONSTRAINT "agent_evaluation_cases_criteria_check" CHECK ("criteria" IS NULL OR char_length("criteria") <= 2000),
    CONSTRAINT "agent_evaluation_cases_document_check" CHECK ("document" IS NULL OR jsonb_typeof("document") = 'object'),
    CONSTRAINT "agent_evaluation_cases_approved_check" CHECK ("content_approved" = true)
);

-- CreateTable
CREATE TABLE "business"."agent_evaluation_records" (
    "id" TEXT NOT NULL,
    "batch_id" TEXT NOT NULL,
    "case_key" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "trace_id" TEXT NOT NULL,
    "invocation_id" TEXT,
    "record_status" TEXT NOT NULL,
    "error_code" TEXT,
    "sample" JSONB NOT NULL,
    "criteria" TEXT,
    "reply" TEXT NOT NULL,
    "tool_evidence" JSONB NOT NULL,
    "versions" JSONB NOT NULL,
    "usage" JSONB NOT NULL,
    "review_verdict" TEXT,
    "review_score" INTEGER,
    "review_comment" TEXT,
    "reviewed_at" TIMESTAMP(3),
    "review_revision" INTEGER NOT NULL DEFAULT 0,
    "export_status" TEXT NOT NULL DEFAULT 'pending',
    "export_attempts" INTEGER NOT NULL DEFAULT 0,
    "last_export_error" TEXT,
    "exported_at" TIMESTAMP(3),
    "base_exported" BOOLEAN NOT NULL DEFAULT false,
    "exported_review_revision" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "agent_evaluation_records_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "agent_evaluation_records_batch_key" UNIQUE ("batch_id", "case_key"),
    CONSTRAINT "agent_evaluation_records_workbench_check" CHECK ("workbench" = 'ic'),
    CONSTRAINT "agent_evaluation_records_user_check" CHECK (char_length("user_id") BETWEEN 1 AND 128),
    CONSTRAINT "agent_evaluation_records_trace_check" CHECK (char_length("trace_id") BETWEEN 1 AND 128),
    CONSTRAINT "agent_evaluation_records_status_check" CHECK ("record_status" IN ('completed', 'failed')),
    CONSTRAINT "agent_evaluation_records_error_check" CHECK ("error_code" IS NULL OR char_length("error_code") BETWEEN 1 AND 128),
    CONSTRAINT "agent_evaluation_records_sample_check" CHECK (jsonb_typeof("sample") = 'object'),
    CONSTRAINT "agent_evaluation_records_criteria_check" CHECK ("criteria" IS NULL OR char_length("criteria") <= 2000),
    CONSTRAINT "agent_evaluation_records_evidence_check" CHECK (jsonb_typeof("tool_evidence") = 'array'),
    CONSTRAINT "agent_evaluation_records_versions_check" CHECK (jsonb_typeof("versions") = 'object'),
    CONSTRAINT "agent_evaluation_records_usage_check" CHECK (jsonb_typeof("usage") = 'object'),
    CONSTRAINT "agent_evaluation_records_review_verdict_check" CHECK ("review_verdict" IS NULL OR "review_verdict" IN ('approved', 'needs_revision')),
    CONSTRAINT "agent_evaluation_records_review_score_check" CHECK ("review_score" IS NULL OR "review_score" BETWEEN 0 AND 5),
    CONSTRAINT "agent_evaluation_records_review_comment_check" CHECK ("review_comment" IS NULL OR char_length("review_comment") <= 4000),
    CONSTRAINT "agent_evaluation_records_review_revision_check" CHECK ("review_revision" >= 0),
    CONSTRAINT "agent_evaluation_records_export_status_check" CHECK ("export_status" IN ('pending', 'exported')),
    CONSTRAINT "agent_evaluation_records_export_attempts_check" CHECK ("export_attempts" >= 0),
    CONSTRAINT "agent_evaluation_records_export_error_check" CHECK ("last_export_error" IS NULL OR char_length("last_export_error") BETWEEN 1 AND 200),
    CONSTRAINT "agent_evaluation_records_export_revision_check" CHECK ("exported_review_revision" >= 0)
);

-- CreateIndex
CREATE INDEX "agent_evaluation_batches_scope_created_idx"
ON "business"."agent_evaluation_batches"("workspace_id", "owner_namespace", "workbench", "user_id", "created_at");

-- CreateIndex
CREATE INDEX "agent_evaluation_batches_metrics_idx"
ON "business"."agent_evaluation_batches"("workspace_id", "owner_namespace", "workbench", "created_at");

-- CreateIndex
CREATE INDEX "agent_evaluation_cases_scope_batch_idx"
ON "business"."agent_evaluation_cases"("workspace_id", "owner_namespace", "workbench", "user_id", "batch_id");

-- CreateIndex
CREATE INDEX "agent_evaluation_records_scope_batch_idx"
ON "business"."agent_evaluation_records"("workspace_id", "owner_namespace", "workbench", "user_id", "batch_id");

-- CreateIndex
CREATE INDEX "agent_evaluation_records_metrics_idx"
ON "business"."agent_evaluation_records"("workspace_id", "owner_namespace", "workbench", "export_status");

-- Runtime role receives DML only on the tables owned by the observability module.
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."agent_evaluation_batches" TO "observability_app";
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."agent_evaluation_cases" TO "observability_app";
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."agent_evaluation_records" TO "observability_app";
