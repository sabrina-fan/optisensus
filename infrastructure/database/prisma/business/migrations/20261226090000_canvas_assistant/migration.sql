-- CreateTable
CREATE TABLE "business"."canvas_assistant_grants" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "canvas_id" TEXT NOT NULL,
    "token_hash" TEXT NOT NULL,
    "allowed_tools" JSONB NOT NULL,
    "allowed_node_ids" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'active',
    "revision" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "revoked_at" TIMESTAMP(3),
    CONSTRAINT "canvas_assistant_grants_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "canvas_assistant_grants_workbench_check" CHECK ("workbench" = 'ic'),
    CONSTRAINT "canvas_assistant_grants_user_check" CHECK (char_length("user_id") BETWEEN 1 AND 128),
    CONSTRAINT "canvas_assistant_grants_canvas_check" CHECK (char_length("canvas_id") BETWEEN 1 AND 128),
    CONSTRAINT "canvas_assistant_grants_token_hash_check" CHECK (char_length("token_hash") = 64),
    CONSTRAINT "canvas_assistant_grants_tools_check" CHECK (jsonb_typeof("allowed_tools") = 'array'),
    CONSTRAINT "canvas_assistant_grants_nodes_check" CHECK (jsonb_typeof("allowed_node_ids") = 'array'),
    CONSTRAINT "canvas_assistant_grants_status_check" CHECK ("status" IN ('active', 'revoked')),
    CONSTRAINT "canvas_assistant_grants_revision_check" CHECK ("revision" >= 1),
    CONSTRAINT "canvas_assistant_grants_revoked_at_check" CHECK (
        ("status" = 'active' AND "revoked_at" IS NULL)
        OR ("status" = 'revoked' AND "revoked_at" IS NOT NULL)
    )
);

-- CreateTable
CREATE TABLE "business"."canvas_assistant_changes" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "canvas_id" TEXT NOT NULL,
    "grant_id" TEXT NOT NULL,
    "base_version" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "summary" TEXT NOT NULL,
    "operations" JSONB NOT NULL,
    "before_document" JSONB NOT NULL,
    "after_document" JSONB NOT NULL,
    "applied_version" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "confirmed_at" TIMESTAMP(3),
    "undone_at" TIMESTAMP(3),
    CONSTRAINT "canvas_assistant_changes_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "canvas_assistant_changes_workbench_check" CHECK ("workbench" = 'ic'),
    CONSTRAINT "canvas_assistant_changes_user_check" CHECK (char_length("user_id") BETWEEN 1 AND 128),
    CONSTRAINT "canvas_assistant_changes_canvas_check" CHECK (char_length("canvas_id") BETWEEN 1 AND 128),
    CONSTRAINT "canvas_assistant_changes_grant_check" CHECK (char_length("grant_id") BETWEEN 1 AND 128),
    CONSTRAINT "canvas_assistant_changes_base_version_check" CHECK ("base_version" >= 1),
    CONSTRAINT "canvas_assistant_changes_status_check" CHECK ("status" IN ('pending', 'applied', 'rejected', 'undone')),
    CONSTRAINT "canvas_assistant_changes_summary_check" CHECK (char_length("summary") BETWEEN 1 AND 500),
    CONSTRAINT "canvas_assistant_changes_operations_check" CHECK (jsonb_typeof("operations") = 'array'),
    CONSTRAINT "canvas_assistant_changes_before_check" CHECK (jsonb_typeof("before_document") = 'object'),
    CONSTRAINT "canvas_assistant_changes_after_check" CHECK (jsonb_typeof("after_document") = 'object'),
    CONSTRAINT "canvas_assistant_changes_status_version_check" CHECK (
        ("status" IN ('pending', 'rejected') AND "applied_version" IS NULL)
        OR ("status" IN ('applied', 'undone') AND "applied_version" IS NOT NULL)
    )
);

-- CreateTable
CREATE TABLE "business"."canvas_assistant_audit" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "canvas_id" TEXT NOT NULL,
    "grant_id" TEXT,
    "change_id" TEXT,
    "action" TEXT NOT NULL,
    "outcome" TEXT NOT NULL,
    "tool_name" TEXT,
    "reason" TEXT,
    "details" JSONB NOT NULL,
    "trace_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "canvas_assistant_audit_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "canvas_assistant_audit_workbench_check" CHECK ("workbench" = 'ic'),
    CONSTRAINT "canvas_assistant_audit_user_check" CHECK (char_length("user_id") BETWEEN 1 AND 128),
    CONSTRAINT "canvas_assistant_audit_canvas_check" CHECK (char_length("canvas_id") BETWEEN 1 AND 128),
    CONSTRAINT "canvas_assistant_audit_action_check" CHECK (char_length("action") BETWEEN 1 AND 64),
    CONSTRAINT "canvas_assistant_audit_outcome_check" CHECK ("outcome" IN ('ok', 'denied', 'error')),
    CONSTRAINT "canvas_assistant_audit_tool_check" CHECK ("tool_name" IS NULL OR char_length("tool_name") BETWEEN 1 AND 64),
    CONSTRAINT "canvas_assistant_audit_reason_check" CHECK ("reason" IS NULL OR char_length("reason") BETWEEN 1 AND 128),
    CONSTRAINT "canvas_assistant_audit_details_check" CHECK (jsonb_typeof("details") = 'object')
);

-- CreateIndex
CREATE INDEX "canvas_assistant_grants_workspace_id_owner_namespace_workbench_canvas_id_user_id_idx"
ON "business"."canvas_assistant_grants"("workspace_id", "owner_namespace", "workbench", "canvas_id", "user_id");

-- CreateIndex
CREATE INDEX "canvas_assistant_grants_canvas_id_user_id_status_idx"
ON "business"."canvas_assistant_grants"("canvas_id", "user_id", "status");

-- CreateIndex
CREATE INDEX "canvas_assistant_changes_workspace_id_owner_namespace_workbench_canvas_id_user_id_created_at_idx"
ON "business"."canvas_assistant_changes"("workspace_id", "owner_namespace", "workbench", "canvas_id", "user_id", "created_at");

-- CreateIndex
CREATE INDEX "canvas_assistant_changes_canvas_id_user_id_status_idx"
ON "business"."canvas_assistant_changes"("canvas_id", "user_id", "status");

-- CreateIndex
CREATE INDEX "canvas_assistant_audit_workspace_id_owner_namespace_workbench_canvas_id_user_id_created_at_idx"
ON "business"."canvas_assistant_audit"("workspace_id", "owner_namespace", "workbench", "canvas_id", "user_id", "created_at");

-- CreateIndex
CREATE INDEX "canvas_assistant_audit_canvas_id_user_id_action_idx"
ON "business"."canvas_assistant_audit"("canvas_id", "user_id", "action");

-- Runtime role receives DML only on the tables owned by the canvas module.
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."canvas_assistant_grants" TO "canvas_app";
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."canvas_assistant_changes" TO "canvas_app";
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."canvas_assistant_audit" TO "canvas_app";
