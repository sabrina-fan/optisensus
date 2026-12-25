-- AlterTable: soft-delete markers for JM tasks while preserving task data and references.
ALTER TABLE "business"."jm_tasks"
  ADD COLUMN "deleted_at" TIMESTAMP(3),
  ADD COLUMN "deleted_by_user_id" TEXT;

ALTER TABLE "business"."jm_tasks"
  ADD CONSTRAINT "jm_tasks_deleted_consistency_check" CHECK (
    ("deleted_at" IS NULL AND "deleted_by_user_id" IS NULL)
    OR ("deleted_at" IS NOT NULL AND "deleted_by_user_id" IS NOT NULL)
  );

-- CreateIndex
CREATE INDEX "jm_tasks_scope_deleted_idx"
ON "business"."jm_tasks"("workspace_id", "owner_namespace", "workbench", "project_id", "deleted_at");

-- CreateTable: durable recycle-bin entries with safe summary, trace, and purge state.
CREATE TABLE "business"."jm_task_deletions" (
    "id" TEXT NOT NULL,
    "task_id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "state" TEXT NOT NULL DEFAULT 'deleted',
    "summary" JSONB NOT NULL DEFAULT '{}'::jsonb,
    "trace" JSONB NOT NULL DEFAULT '[]'::jsonb,
    "deleted_at" TIMESTAMP(3) NOT NULL,
    "deleted_by_user_id" TEXT NOT NULL,
    "restored_at" TIMESTAMP(3),
    "restored_by_user_id" TEXT,
    "purge_started_at" TIMESTAMP(3),
    "purged_at" TIMESTAMP(3),
    "purged_by_user_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "jm_task_deletions_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "jm_task_deletions_task_unique" UNIQUE ("task_id"),
    CONSTRAINT "jm_task_deletions_workbench_check" CHECK ("workbench" = 'jm'),
    CONSTRAINT "jm_task_deletions_state_check" CHECK ("state" IN ('deleted', 'restored', 'purging', 'purged')),
    CONSTRAINT "jm_task_deletions_summary_check" CHECK (jsonb_typeof("summary") = 'object'),
    CONSTRAINT "jm_task_deletions_trace_check" CHECK (jsonb_typeof("trace") = 'array'),
    CONSTRAINT "jm_task_deletions_purged_check" CHECK (
        ("state" = 'purged' AND "purged_at" IS NOT NULL AND "purged_by_user_id" IS NOT NULL)
        OR ("state" <> 'purged' AND "purged_at" IS NULL AND "purged_by_user_id" IS NULL)
    )
);

-- CreateIndex
CREATE INDEX "jm_task_deletions_scope_state_deleted_idx"
ON "business"."jm_task_deletions"("workspace_id", "owner_namespace", "workbench", "project_id", "state", "deleted_at");

-- Runtime role receives DML only on JM task deletion records.
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."jm_task_deletions" TO "jm_app";
