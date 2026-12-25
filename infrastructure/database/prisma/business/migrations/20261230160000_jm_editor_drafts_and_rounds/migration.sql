-- AlterTable: round identity for JM tasks (same task id across re-use rounds).
ALTER TABLE "business"."jm_tasks"
  ADD COLUMN "round_number" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN "round_key" TEXT NOT NULL DEFAULT 'r1';

ALTER TABLE "business"."jm_tasks"
  ADD CONSTRAINT "jm_tasks_round_number_check" CHECK ("round_number" >= 1),
  ADD CONSTRAINT "jm_tasks_round_key_check" CHECK (char_length("round_key") > 0);

-- CreateTable: archived rounds with frozen snapshot, outputs and authorization proof.
CREATE TABLE "business"."jm_task_rounds" (
    "id" TEXT NOT NULL,
    "task_id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "round_number" INTEGER NOT NULL,
    "round_key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "archived_at" TIMESTAMP(3) NOT NULL,
    "budget" DOUBLE PRECISION NOT NULL,
    "spent" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "authorized" BOOLEAN NOT NULL DEFAULT false,
    "output" JSONB,
    "snapshot" JSONB NOT NULL,
    "request_key" TEXT,
    "created_by_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "jm_task_rounds_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "jm_task_rounds_task_round_unique" UNIQUE ("task_id", "round_number"),
    CONSTRAINT "jm_task_rounds_task_request_key_unique" UNIQUE ("task_id", "request_key"),
    CONSTRAINT "jm_task_rounds_workbench_check" CHECK ("workbench" = 'jm'),
    CONSTRAINT "jm_task_rounds_round_number_check" CHECK ("round_number" >= 1),
    CONSTRAINT "jm_task_rounds_round_key_check" CHECK (char_length("round_key") > 0),
    CONSTRAINT "jm_task_rounds_budget_check" CHECK ("budget" >= 0 AND "spent" >= 0),
    CONSTRAINT "jm_task_rounds_snapshot_check" CHECK (jsonb_typeof("snapshot") = 'object'),
    CONSTRAINT "jm_task_rounds_output_check" CHECK ("output" IS NULL OR jsonb_typeof("output") = 'object')
);

-- CreateIndex
CREATE INDEX "jm_task_rounds_task_round_idx"
ON "business"."jm_task_rounds"("task_id", "round_number");

-- CreateIndex
CREATE INDEX "jm_task_rounds_scope_idx"
ON "business"."jm_task_rounds"("workspace_id", "owner_namespace", "workbench", "project_id");

-- CreateTable: isolated editor drafts per task, round and checkpoint.
CREATE TABLE "business"."jm_editor_drafts" (
    "id" TEXT NOT NULL,
    "task_id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "round_key" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "baseline" TEXT NOT NULL,
    "snapshot" JSONB NOT NULL,
    "pending" BOOLEAN NOT NULL DEFAULT true,
    "edited_at" BIGINT NOT NULL,
    "checkpoint" TEXT NOT NULL,
    "saved_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "jm_editor_drafts_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "jm_editor_drafts_task_checkpoint_unique" UNIQUE ("task_id", "checkpoint"),
    CONSTRAINT "jm_editor_drafts_workbench_check" CHECK ("workbench" = 'jm'),
    CONSTRAINT "jm_editor_drafts_round_key_check" CHECK (char_length("round_key") > 0),
    CONSTRAINT "jm_editor_drafts_checkpoint_check" CHECK (char_length("checkpoint") > 0),
    CONSTRAINT "jm_editor_drafts_version_check" CHECK ("version" = 1),
    CONSTRAINT "jm_editor_drafts_edited_at_check" CHECK ("edited_at" >= 0),
    CONSTRAINT "jm_editor_drafts_snapshot_check" CHECK (jsonb_typeof("snapshot") = 'object')
);

-- CreateIndex
CREATE INDEX "jm_editor_drafts_task_round_idx"
ON "business"."jm_editor_drafts"("task_id", "round_key", "edited_at");

-- CreateIndex
CREATE INDEX "jm_editor_drafts_scope_idx"
ON "business"."jm_editor_drafts"("workspace_id", "owner_namespace", "workbench", "project_id");

-- Runtime role receives DML only on JM drafts and round archive records.
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."jm_task_rounds" TO "jm_app";
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."jm_editor_drafts" TO "jm_app";
