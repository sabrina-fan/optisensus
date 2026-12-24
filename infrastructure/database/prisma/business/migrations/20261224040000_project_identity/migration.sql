-- AlterTable
ALTER TABLE "business"."projects" ADD COLUMN "workbench" TEXT;
ALTER TABLE "business"."projects" ADD COLUMN "version" INTEGER NOT NULL DEFAULT 1;

-- Backfill the workbench for existing rows from their owning entitlement.
UPDATE "business"."projects" AS "p"
SET "workbench" = "e"."workbench"
FROM "business"."workbench_entitlements" AS "e"
WHERE "e"."workspace_id" = "p"."workspace_id"
  AND "e"."owner_namespace" = "p"."owner_namespace";

-- AddCheckConstraint
ALTER TABLE "business"."projects"
    ADD CONSTRAINT "projects_workbench_check" CHECK ("workbench" IS NULL OR "workbench" IN ('ic', 'cy', 'jm'));
ALTER TABLE "business"."projects"
    ADD CONSTRAINT "projects_version_check" CHECK ("version" >= 1);

-- CreateIndex
CREATE INDEX "projects_workspace_id_workbench_owner_namespace_idx" ON "business"."projects"("workspace_id", "workbench", "owner_namespace");
