ALTER TABLE "business"."business_tasks"
  ADD COLUMN IF NOT EXISTS "lease_token" TEXT;

ALTER TABLE "business"."asset_hold_outbox"
  ADD COLUMN IF NOT EXISTS "lease_token" TEXT,
  ADD COLUMN IF NOT EXISTS "max_attempts" INTEGER NOT NULL DEFAULT 3,
  ADD COLUMN IF NOT EXISTS "next_attempt_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "last_error_code" TEXT,
  ADD COLUMN IF NOT EXISTS "dead_lettered_at" TIMESTAMP(3);

CREATE INDEX IF NOT EXISTS "asset_hold_outbox_status_next_attempt_at_idx"
  ON "business"."asset_hold_outbox"("status", "next_attempt_at");

ALTER TABLE "business"."jm_hold_outbox"
  ADD COLUMN IF NOT EXISTS "lease_token" TEXT,
  ADD COLUMN IF NOT EXISTS "max_attempts" INTEGER NOT NULL DEFAULT 3,
  ADD COLUMN IF NOT EXISTS "next_attempt_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "last_error_code" TEXT,
  ADD COLUMN IF NOT EXISTS "dead_lettered_at" TIMESTAMP(3);

CREATE INDEX IF NOT EXISTS "jm_hold_outbox_status_next_attempt_at_idx"
  ON "business"."jm_hold_outbox"("status", "next_attempt_at");

ALTER TABLE "business"."asset_hold_outbox"
  DROP CONSTRAINT IF EXISTS "asset_hold_outbox_status_check",
  ADD CONSTRAINT "asset_hold_outbox_status_check" CHECK ("status" IN ('pending', 'done', 'dead'));

ALTER TABLE "business"."jm_hold_outbox"
  DROP CONSTRAINT IF EXISTS "jm_hold_outbox_status_check",
  ADD CONSTRAINT "jm_hold_outbox_status_check" CHECK ("status" IN ('pending', 'done', 'dead'));

ALTER TABLE "business"."jm_hold_outbox"
  DROP CONSTRAINT IF EXISTS "jm_hold_outbox_completed_state_check",
  ADD CONSTRAINT "jm_hold_outbox_completed_state_check" CHECK (
    ("status" IN ('pending', 'dead') AND "completed_at" IS NULL)
    OR ("status" = 'done' AND "completed_at" IS NOT NULL)
  );
