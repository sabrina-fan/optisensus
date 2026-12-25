-- AlterTable: PostgreSQL worker leases and grant rebind timestamp for business tasks.
ALTER TABLE "business"."business_tasks"
  ADD COLUMN "lease_owner" TEXT,
  ADD COLUMN "lease_expires_at" TIMESTAMP(3),
  ADD COLUMN "execution_rebound_at" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "business_tasks_status_lease_expires_at_idx"
ON "business"."business_tasks"("status", "lease_expires_at");

UPDATE "business"."business_tasks"
  SET "execution_rebound_at" = "updated_at"
  WHERE "execution_id" IS NOT NULL AND "execution_rebound_at" IS NULL;

-- AlterTable: worker leases for asset hold compensation outbox.
ALTER TABLE "business"."asset_hold_outbox"
  ADD COLUMN "lease_owner" TEXT,
  ADD COLUMN "lease_expires_at" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "asset_hold_outbox_status_lease_expires_at_idx"
ON "business"."asset_hold_outbox"("status", "lease_expires_at");

-- AlterTable: worker leases for JM hold release outbox.
ALTER TABLE "business"."jm_hold_outbox"
  ADD COLUMN "lease_owner" TEXT,
  ADD COLUMN "lease_expires_at" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "jm_hold_outbox_status_lease_expires_at_idx"
ON "business"."jm_hold_outbox"("status", "lease_expires_at");
