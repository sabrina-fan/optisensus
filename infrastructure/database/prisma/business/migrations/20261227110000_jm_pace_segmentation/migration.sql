-- Add calibrated pacing, balanced segment timing and pace measurement audit to JM tasks.
ALTER TABLE "business"."jm_tasks"
  ADD COLUMN "duration_source" TEXT NOT NULL DEFAULT 'auto',
  ADD COLUMN "expected_seconds" DOUBLE PRECISION,
  ADD COLUMN "timing" JSONB,
  ADD COLUMN "pace_profile" JSONB,
  ADD COLUMN "pace_analysis" JSONB;

ALTER TABLE "business"."jm_tasks"
  ADD CONSTRAINT "jm_tasks_duration_source_check" CHECK ("duration_source" IN ('auto', 'text', 'benchmark')),
  ADD CONSTRAINT "jm_tasks_expected_seconds_check" CHECK (
    "expected_seconds" IS NULL OR ("expected_seconds" > 0 AND "expected_seconds" <= 6000)
  ),
  ADD CONSTRAINT "jm_tasks_timing_object_check" CHECK (
    "timing" IS NULL OR jsonb_typeof("timing") = 'object'
  ),
  ADD CONSTRAINT "jm_tasks_pace_profile_object_check" CHECK (
    "pace_profile" IS NULL OR jsonb_typeof("pace_profile") = 'object'
  ),
  ADD CONSTRAINT "jm_tasks_pace_analysis_object_check" CHECK (
    "pace_analysis" IS NULL OR jsonb_typeof("pace_analysis") = 'object'
  );

CREATE TABLE "business"."jm_pace_measurements" (
    "id" TEXT NOT NULL,
    "task_id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "analysis_id" TEXT,
    "status" TEXT NOT NULL,
    "profile_key" TEXT NOT NULL,
    "speed" DOUBLE PRECISION,
    "spoken_characters" INTEGER,
    "effective_ms" INTEGER,
    "error_code" TEXT,
    "error_message" TEXT,
    "evidence" JSONB,
    "created_by_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "jm_pace_measurements_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "jm_pace_measurements_workbench_check" CHECK ("workbench" = 'jm'),
    CONSTRAINT "jm_pace_measurements_status_check" CHECK ("status" IN ('succeeded', 'rejected', 'failed')),
    CONSTRAINT "jm_pace_measurements_profile_key_check" CHECK (
        "profile_key" ~ '^[A-Za-z0-9._:-]{1,128}$'
    ),
    CONSTRAINT "jm_pace_measurements_speed_check" CHECK ("speed" IS NULL OR "speed" > 0),
    CONSTRAINT "jm_pace_measurements_spoken_check" CHECK (
        "spoken_characters" IS NULL OR "spoken_characters" >= 0
    ),
    CONSTRAINT "jm_pace_measurements_effective_ms_check" CHECK (
        "effective_ms" IS NULL OR "effective_ms" >= 0
    ),
    CONSTRAINT "jm_pace_measurements_evidence_check" CHECK (
        "evidence" IS NULL OR jsonb_typeof("evidence") = 'object'
    )
);

CREATE INDEX "jm_pace_measurements_scope_task_idx"
ON "business"."jm_pace_measurements"("workspace_id", "owner_namespace", "workbench", "project_id", "task_id", "created_at");

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."jm_pace_measurements" TO "jm_app";
