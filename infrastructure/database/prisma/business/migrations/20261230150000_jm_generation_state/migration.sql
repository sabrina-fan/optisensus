-- AlterTable: durable per-segment generation orchestration state for JM narration and tour tasks.
ALTER TABLE "business"."jm_tasks"
  ADD COLUMN "generation_state" JSONB;

ALTER TABLE "business"."jm_tasks"
  ADD CONSTRAINT "jm_tasks_generation_state_check" CHECK (
    "generation_state" IS NULL OR jsonb_typeof("generation_state") = 'object'
  );
