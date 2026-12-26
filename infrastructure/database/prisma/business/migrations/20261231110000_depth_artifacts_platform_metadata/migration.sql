-- Phase 1: add platform object metadata columns (nullable until legacy rows are exported)
-- and the durable compensation outbox for depth video holds.
ALTER TABLE "business"."depth_artifacts"
  ADD COLUMN IF NOT EXISTS "platform_version_id" TEXT,
  ADD COLUMN IF NOT EXISTS "holder_id" TEXT,
  ADD COLUMN IF NOT EXISTS "time_base_numerator" INTEGER,
  ADD COLUMN IF NOT EXISTS "time_base_denominator" INTEGER;

CREATE TABLE IF NOT EXISTS "business"."depth_hold_outbox" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "platform_version_id" TEXT NOT NULL,
    "holder_id" TEXT NOT NULL,
    "operation" TEXT NOT NULL DEFAULT 'release',
    "status" TEXT NOT NULL DEFAULT 'pending',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lease_owner" TEXT,
    "lease_expires_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "completed_at" TIMESTAMP(3),
    CONSTRAINT "depth_hold_outbox_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "depth_hold_outbox_workbench_check" CHECK ("workbench" = 'ic'),
    CONSTRAINT "depth_hold_outbox_operation_check" CHECK ("operation" = 'release'),
    CONSTRAINT "depth_hold_outbox_status_check" CHECK ("status" IN ('pending', 'done')),
    CONSTRAINT "depth_hold_outbox_attempts_check" CHECK ("attempts" >= 0),
    CONSTRAINT "depth_hold_outbox_completed_state_check" CHECK (
        ("status" = 'pending' AND "completed_at" IS NULL)
        OR ("status" = 'done' AND "completed_at" IS NOT NULL)
    )
);

CREATE INDEX IF NOT EXISTS "depth_hold_outbox_workspace_id_owner_namespace_workbench_status_idx"
ON "business"."depth_hold_outbox"("workspace_id", "owner_namespace", "workbench", "status");

CREATE INDEX IF NOT EXISTS "depth_hold_outbox_status_lease_expires_at_idx"
ON "business"."depth_hold_outbox"("status", "lease_expires_at");

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."depth_hold_outbox" TO "canvas_app";
