-- AlterTable: persist per-task JM segment budget request bindings while reusing platform usage ledger tables.
ALTER TABLE "business"."jm_tasks"
  ADD COLUMN "budget_requests" JSONB NOT NULL DEFAULT '[]'::jsonb;
