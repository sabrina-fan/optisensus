-- AlterTable
ALTER TABLE "business"."jm_tasks" ADD COLUMN "tour_settings" JSONB;

ALTER TABLE "business"."jm_tasks"
ADD CONSTRAINT "jm_tasks_tour_settings_check" CHECK (
    "tour_settings" IS NULL OR jsonb_typeof("tour_settings") = 'object'
);

-- CreateTable
CREATE TABLE "business"."jm_tour_route_versions" (
    "id" TEXT NOT NULL,
    "task_id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "route_version" INTEGER NOT NULL,
    "task_version" INTEGER NOT NULL,
    "source" TEXT NOT NULL,
    "snapshot" JSONB NOT NULL,
    "snapshot_digest" TEXT NOT NULL,
    "created_by_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "jm_tour_route_versions_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "jm_tour_route_versions_workbench_check" CHECK ("workbench" = 'jm'),
    CONSTRAINT "jm_tour_route_versions_route_version_check" CHECK ("route_version" >= 1),
    CONSTRAINT "jm_tour_route_versions_task_version_check" CHECK ("task_version" >= 1),
    CONSTRAINT "jm_tour_route_versions_source_check" CHECK ("source" IN ('initial', 'save_plan', 'optimize_pending', 'replan', 'save_segments', 'update_task')),
    CONSTRAINT "jm_tour_route_versions_snapshot_check" CHECK (jsonb_typeof("snapshot") = 'object'),
    CONSTRAINT "jm_tour_route_versions_digest_check" CHECK ("snapshot_digest" ~ '^[0-9a-f]{64}$'),
    CONSTRAINT "jm_tour_route_versions_task_route_unique" UNIQUE ("task_id", "route_version")
);

-- CreateIndex
CREATE INDEX "jm_tour_route_versions_task_route_idx"
ON "business"."jm_tour_route_versions"("task_id", "route_version");

-- CreateIndex
CREATE INDEX "jm_tour_route_versions_scope_project_idx"
ON "business"."jm_tour_route_versions"("workspace_id", "owner_namespace", "workbench", "project_id");

-- CreateTable
CREATE TABLE "business"."jm_tour_operations" (
    "id" TEXT NOT NULL,
    "task_id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "sequence" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "before_task_version" INTEGER NOT NULL,
    "after_task_version" INTEGER NOT NULL,
    "before_route_version" INTEGER,
    "after_route_version" INTEGER NOT NULL,
    "before_snapshot" JSONB,
    "after_snapshot" JSONB NOT NULL,
    "updated_segments" JSONB NOT NULL,
    "unchanged_segments" JSONB NOT NULL,
    "summary" JSONB NOT NULL,
    "created_by_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "jm_tour_operations_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "jm_tour_operations_workbench_check" CHECK ("workbench" = 'jm'),
    CONSTRAINT "jm_tour_operations_sequence_check" CHECK ("sequence" >= 1),
    CONSTRAINT "jm_tour_operations_kind_check" CHECK ("kind" IN ('initial', 'save_plan', 'optimize_pending', 'replan', 'save_segments', 'update_task')),
    CONSTRAINT "jm_tour_operations_before_task_version_check" CHECK ("before_task_version" >= 0),
    CONSTRAINT "jm_tour_operations_after_task_version_check" CHECK ("after_task_version" >= 1),
    CONSTRAINT "jm_tour_operations_before_route_version_check" CHECK ("before_route_version" IS NULL OR "before_route_version" >= 1),
    CONSTRAINT "jm_tour_operations_after_route_version_check" CHECK ("after_route_version" >= 1),
    CONSTRAINT "jm_tour_operations_snapshots_check" CHECK (
        ("before_snapshot" IS NULL OR jsonb_typeof("before_snapshot") = 'object')
        AND jsonb_typeof("after_snapshot") = 'object'
    ),
    CONSTRAINT "jm_tour_operations_updated_check" CHECK (jsonb_typeof("updated_segments") = 'array'),
    CONSTRAINT "jm_tour_operations_unchanged_check" CHECK (jsonb_typeof("unchanged_segments") = 'array'),
    CONSTRAINT "jm_tour_operations_summary_check" CHECK (jsonb_typeof("summary") = 'object'),
    CONSTRAINT "jm_tour_operations_task_sequence_unique" UNIQUE ("task_id", "sequence")
);

-- CreateIndex
CREATE INDEX "jm_tour_operations_task_sequence_idx"
ON "business"."jm_tour_operations"("task_id", "sequence");

-- CreateIndex
CREATE INDEX "jm_tour_operations_scope_project_idx"
ON "business"."jm_tour_operations"("workspace_id", "owner_namespace", "workbench", "project_id");

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."jm_tour_route_versions" TO "jm_app";
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."jm_tour_operations" TO "jm_app";
