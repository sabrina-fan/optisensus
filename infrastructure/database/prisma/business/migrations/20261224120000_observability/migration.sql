-- AlterTable
ALTER TABLE "business"."business_tasks" ADD COLUMN "trace_id" TEXT NOT NULL DEFAULT 'trace-unavailable';

-- CreateTable
CREATE TABLE "business"."observability_records" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "project_id" TEXT,
    "trace_id" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "outcome" TEXT NOT NULL,
    "actor_id" TEXT,
    "resource_type" TEXT,
    "resource_id" TEXT,
    "resource_version" INTEGER,
    "request_digest" TEXT,
    "result_summary" JSONB,
    "error_code" TEXT,
    "duration_ms" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "observability_records_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "observability_records_category_check" CHECK (
        "category" IN ('event', 'audit', 'error', 'external_request')
    ),
    CONSTRAINT "observability_records_duration_check" CHECK ("duration_ms" >= 0)
);

-- CreateIndex
CREATE INDEX "observability_records_workspace_id_workbench_trace_id_idx"
ON "business"."observability_records"("workspace_id", "workbench", "trace_id");

-- CreateIndex
CREATE INDEX "observability_records_owner_namespace_workspace_id_workbench_category_created_at_idx"
ON "business"."observability_records"("owner_namespace", "workspace_id", "workbench", "category", "created_at");

-- CreateIndex
CREATE INDEX "observability_records_workspace_id_owner_namespace_workbench_project_id_created_at_idx"
ON "business"."observability_records"("workspace_id", "owner_namespace", "workbench", "project_id", "created_at");

-- Runtime role receives DML only on observability tables owned by the observability capability.
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."observability_records" TO "observability_app";
