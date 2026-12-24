-- CreateTable
CREATE TABLE "business"."workflows" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "latest_version" INTEGER NOT NULL DEFAULT 1,
    "created_by_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "workflows_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "workflows_latest_version_check" CHECK ("latest_version" >= 1)
);

-- CreateIndex
CREATE INDEX "workflows_workspace_id_owner_namespace_workbench_project_id_idx"
ON "business"."workflows"("workspace_id", "owner_namespace", "workbench", "project_id");

-- CreateTable
CREATE TABLE "business"."workflow_versions" (
    "id" TEXT NOT NULL,
    "workflow_id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "definition_json" JSONB NOT NULL,
    "definition_hash" TEXT NOT NULL,
    "created_by_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "workflow_versions_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "workflow_versions_version_check" CHECK ("version" >= 1)
);

-- CreateIndex
CREATE UNIQUE INDEX "workflow_versions_workflow_id_version_key"
ON "business"."workflow_versions"("workflow_id", "version");

-- CreateIndex
CREATE INDEX "workflow_versions_workspace_id_owner_namespace_workbench_project_id_idx"
ON "business"."workflow_versions"("workspace_id", "owner_namespace", "workbench", "project_id");

-- CreateTable
CREATE TABLE "business"."workflow_runs" (
    "id" TEXT NOT NULL,
    "workflow_id" TEXT NOT NULL,
    "workflow_version" INTEGER NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "definition_json" JSONB NOT NULL,
    "inputs_json" JSONB NOT NULL,
    "status" TEXT NOT NULL,
    "created_by_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "completed_at" TIMESTAMP(3),
    CONSTRAINT "workflow_runs_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "workflow_runs_status_check" CHECK (
        "status" IN ('pending', 'running', 'waiting', 'waiting_confirmation', 'succeeded', 'failed')
    ),
    CONSTRAINT "workflow_runs_version_check" CHECK ("workflow_version" >= 1)
);

-- CreateIndex
CREATE INDEX "workflow_runs_workspace_id_owner_namespace_workbench_project_id_status_idx"
ON "business"."workflow_runs"("workspace_id", "owner_namespace", "workbench", "project_id", "status");

-- CreateIndex
CREATE INDEX "workflow_runs_workflow_id_created_at_idx"
ON "business"."workflow_runs"("workflow_id", "created_at");

-- CreateTable
CREATE TABLE "business"."workflow_step_runs" (
    "id" TEXT NOT NULL,
    "run_id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "step_id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "step_type" TEXT NOT NULL,
    "depends_on_json" JSONB NOT NULL,
    "requires_json" JSONB NOT NULL,
    "status" TEXT NOT NULL,
    "attempt" INTEGER NOT NULL DEFAULT 0,
    "task_id" TEXT,
    "task_status" TEXT,
    "output_json" JSONB,
    "error_json" JSONB,
    "decision_json" JSONB,
    "attempts_json" JSONB NOT NULL,
    "started_at" TIMESTAMP(3),
    "completed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "workflow_step_runs_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "workflow_step_runs_step_type_check" CHECK ("step_type" IN ('execute', 'confirm')),
    CONSTRAINT "workflow_step_runs_status_check" CHECK (
        "status" IN ('pending', 'running', 'waiting_confirmation', 'succeeded', 'failed')
    ),
    CONSTRAINT "workflow_step_runs_attempt_check" CHECK ("attempt" >= 0)
);

-- CreateIndex
CREATE UNIQUE INDEX "workflow_step_runs_run_id_step_id_key"
ON "business"."workflow_step_runs"("run_id", "step_id");

-- CreateIndex
CREATE INDEX "workflow_step_runs_workspace_id_owner_namespace_workbench_project_id_run_id_idx"
ON "business"."workflow_step_runs"("workspace_id", "owner_namespace", "workbench", "project_id", "run_id");

-- Runtime role receives DML only on workflow tables owned by the workflows capability.
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."workflows" TO "workflows_app";
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."workflow_versions" TO "workflows_app";
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."workflow_runs" TO "workflows_app";
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."workflow_step_runs" TO "workflows_app";
