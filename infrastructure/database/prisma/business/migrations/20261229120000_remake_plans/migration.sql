-- CreateTable
CREATE TABLE "business"."remake_plans" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "reference_id" TEXT NOT NULL,
    "request_key" TEXT NOT NULL,
    "request_hash" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "latest_version" INTEGER NOT NULL DEFAULT 1,
    "analysis_status" TEXT NOT NULL DEFAULT 'ready',
    "analysis_generation" INTEGER NOT NULL DEFAULT 1,
    "active_analysis_id" TEXT,
    "analysis_json" JSONB,
    "analysis_error_json" JSONB,
    "created_by_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "remake_plans_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "remake_plans_workbench_check" CHECK ("workbench" = 'ic'),
    CONSTRAINT "remake_plans_request_key_check" CHECK ("request_key" ~ '^[A-Za-z0-9._:-]{1,128}$'),
    CONSTRAINT "remake_plans_request_hash_check" CHECK ("request_hash" ~ '^[0-9a-f]{64}$'),
    CONSTRAINT "remake_plans_latest_version_check" CHECK ("latest_version" >= 1),
    CONSTRAINT "remake_plans_analysis_generation_check" CHECK ("analysis_generation" >= 1),
    CONSTRAINT "remake_plans_analysis_status_check" CHECK ("analysis_status" IN ('pending', 'analyzing', 'ready', 'flagged', 'failed', 'cancelled'))
);

-- CreateIndex
CREATE UNIQUE INDEX "remake_plans_scope_request_key"
ON "business"."remake_plans"("workspace_id", "owner_namespace", "project_id", "request_key");

-- CreateIndex
CREATE INDEX "remake_plans_scope_reference_idx"
ON "business"."remake_plans"("workspace_id", "owner_namespace", "project_id", "reference_id", "created_at");

-- CreateTable
CREATE TABLE "business"."remake_plan_versions" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "plan_id" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "snapshot_json" JSONB NOT NULL,
    "snapshot_digest" TEXT NOT NULL,
    "created_by_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "remake_plan_versions_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "remake_plan_versions_workbench_check" CHECK ("workbench" = 'ic'),
    CONSTRAINT "remake_plan_versions_version_check" CHECK ("version" >= 1),
    CONSTRAINT "remake_plan_versions_snapshot_digest_check" CHECK ("snapshot_digest" ~ '^[0-9a-f]{64}$'),
    CONSTRAINT "remake_plan_versions_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "business"."remake_plans"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "remake_plan_versions_plan_version_key"
ON "business"."remake_plan_versions"("plan_id", "version");

-- CreateIndex
CREATE INDEX "remake_plan_versions_scope_idx"
ON "business"."remake_plan_versions"("workspace_id", "owner_namespace", "project_id", "plan_id", "version");

-- CreateTable
CREATE TABLE "business"."remake_runs" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "plan_id" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "request_key" TEXT NOT NULL,
    "request_hash" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "engine" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'queued',
    "attempt" INTEGER NOT NULL DEFAULT 1,
    "cancel_requested" BOOLEAN NOT NULL DEFAULT false,
    "snapshot_digest" TEXT NOT NULL,
    "plan_digest" TEXT NOT NULL,
    "output_version_id" TEXT,
    "output_sha256" TEXT,
    "output_bytes" BIGINT,
    "file_name" TEXT,
    "content_type" TEXT,
    "manifest_json" JSONB NOT NULL,
    "review_json" JSONB,
    "error_code" TEXT,
    "error_message" TEXT,
    "started_at" TIMESTAMP(3),
    "completed_at" TIMESTAMP(3),
    "created_by_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "remake_runs_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "remake_runs_workbench_check" CHECK ("workbench" = 'ic'),
    CONSTRAINT "remake_runs_version_check" CHECK ("version" >= 1),
    CONSTRAINT "remake_runs_request_key_check" CHECK ("request_key" ~ '^[A-Za-z0-9._:-]{1,128}$'),
    CONSTRAINT "remake_runs_request_hash_check" CHECK ("request_hash" ~ '^[0-9a-f]{64}$'),
    CONSTRAINT "remake_runs_kind_check" CHECK ("kind" IN ('preview', 'export')),
    CONSTRAINT "remake_runs_engine_check" CHECK ("engine" IN ('self', 'internal-popost')),
    CONSTRAINT "remake_runs_status_check" CHECK ("status" IN ('queued', 'running', 'succeeded', 'failed', 'cancelled', 'interrupted')),
    CONSTRAINT "remake_runs_attempt_check" CHECK ("attempt" >= 1),
    CONSTRAINT "remake_runs_snapshot_digest_check" CHECK ("snapshot_digest" ~ '^[0-9a-f]{64}$'),
    CONSTRAINT "remake_runs_plan_digest_check" CHECK ("plan_digest" ~ '^[0-9a-f]{64}$'),
    CONSTRAINT "remake_runs_output_check" CHECK (
        ("status" = 'succeeded' AND "output_version_id" IS NOT NULL AND "output_sha256" IS NOT NULL AND "output_sha256" ~ '^[0-9a-f]{64}$' AND "output_bytes" IS NOT NULL AND "output_bytes" > 0)
        OR ("status" <> 'succeeded' AND "output_version_id" IS NULL AND "output_sha256" IS NULL)
    ),
    CONSTRAINT "remake_runs_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "business"."remake_plans"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "remake_runs_plan_request_key"
ON "business"."remake_runs"("plan_id", "request_key");

-- CreateIndex
CREATE INDEX "remake_runs_scope_plan_idx"
ON "business"."remake_runs"("workspace_id", "owner_namespace", "project_id", "plan_id", "created_at");

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."remake_plans" TO "canvas_app";
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."remake_plan_versions" TO "canvas_app";
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."remake_runs" TO "canvas_app";
