-- CreateTable
CREATE TABLE "business"."image_workflow_bindings" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "canvas_id" TEXT NOT NULL,
    "node_id" TEXT NOT NULL,
    "template_id" TEXT NOT NULL,
    "template_version" INTEGER NOT NULL,
    "template_name" TEXT NOT NULL,
    "template_snapshot_json" JSONB NOT NULL,
    "template_snapshot_hash" TEXT NOT NULL,
    "config_json" JSONB NOT NULL,
    "canvas_version" INTEGER NOT NULL,
    "created_by_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "image_workflow_bindings_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "image_workflow_bindings_workbench_check" CHECK ("workbench" = 'ic'),
    CONSTRAINT "image_workflow_bindings_template_version_check" CHECK ("template_version" >= 1),
    CONSTRAINT "image_workflow_bindings_canvas_version_check" CHECK ("canvas_version" >= 1)
);

-- CreateIndex
CREATE INDEX "image_workflow_bindings_scope_created_idx"
ON "business"."image_workflow_bindings"("workspace_id", "owner_namespace", "workbench", "project_id", "created_at");

-- CreateIndex
CREATE INDEX "image_workflow_bindings_node_idx"
ON "business"."image_workflow_bindings"("workspace_id", "owner_namespace", "workbench", "canvas_id", "node_id");

-- CreateTable
CREATE TABLE "business"."image_workflow_runs" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "binding_id" TEXT NOT NULL,
    "canvas_id" TEXT NOT NULL,
    "node_id" TEXT NOT NULL,
    "template_id" TEXT NOT NULL,
    "template_version" INTEGER NOT NULL,
    "template_name" TEXT NOT NULL,
    "template_snapshot_json" JSONB NOT NULL,
    "template_snapshot_hash" TEXT NOT NULL,
    "config_json" JSONB NOT NULL,
    "canvas_base_version" INTEGER NOT NULL,
    "idempotency_key" TEXT NOT NULL,
    "request_hash" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "total" INTEGER NOT NULL,
    "created_by_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "completed_at" TIMESTAMP(3),
    CONSTRAINT "image_workflow_runs_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "image_workflow_runs_workbench_check" CHECK ("workbench" = 'ic'),
    CONSTRAINT "image_workflow_runs_status_check" CHECK (
        "status" IN ('pending', 'running', 'succeeded', 'partial', 'failed', 'cancelled')
    ),
    CONSTRAINT "image_workflow_runs_template_version_check" CHECK ("template_version" >= 1),
    CONSTRAINT "image_workflow_runs_canvas_base_version_check" CHECK ("canvas_base_version" >= 1),
    CONSTRAINT "image_workflow_runs_total_check" CHECK ("total" >= 2)
);

-- CreateIndex
CREATE UNIQUE INDEX "image_workflow_runs_scope_idempotency_key"
ON "business"."image_workflow_runs"("workspace_id", "owner_namespace", "workbench", "project_id", "idempotency_key");

-- CreateIndex
CREATE INDEX "image_workflow_runs_scope_created_idx"
ON "business"."image_workflow_runs"("workspace_id", "owner_namespace", "workbench", "project_id", "created_at");

-- CreateIndex
CREATE INDEX "image_workflow_runs_binding_created_idx"
ON "business"."image_workflow_runs"("binding_id", "created_at");

-- CreateTable
CREATE TABLE "business"."image_workflow_items" (
    "id" TEXT NOT NULL,
    "run_id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "label" TEXT NOT NULL,
    "variables_json" JSONB NOT NULL,
    "prompt" TEXT NOT NULL,
    "parameters_json" JSONB NOT NULL,
    "status" TEXT NOT NULL,
    "invocation_id" TEXT,
    "invocation_meta_json" JSONB,
    "result_json" JSONB,
    "error_json" JSONB,
    "submitted_at" TIMESTAMP(3),
    "completed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "image_workflow_items_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "image_workflow_items_workbench_check" CHECK ("workbench" = 'ic'),
    CONSTRAINT "image_workflow_items_status_check" CHECK (
        "status" IN ('pending', 'running', 'succeeded', 'failed', 'cancelled')
    ),
    CONSTRAINT "image_workflow_items_position_check" CHECK ("position" >= 0)
);

-- CreateIndex
CREATE UNIQUE INDEX "image_workflow_items_run_position_key"
ON "business"."image_workflow_items"("run_id", "position");

-- CreateIndex
CREATE INDEX "image_workflow_items_scope_run_idx"
ON "business"."image_workflow_items"("workspace_id", "owner_namespace", "workbench", "project_id", "run_id");

-- Runtime role receives DML only on workflow tables owned by the workflows capability.
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."image_workflow_bindings" TO "workflows_app";
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."image_workflow_runs" TO "workflows_app";
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."image_workflow_items" TO "workflows_app";
