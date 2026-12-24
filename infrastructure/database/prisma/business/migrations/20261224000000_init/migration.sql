-- CreateTable
CREATE TABLE "business"."workbench_entitlements" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "workbench_entitlements_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "workbench_entitlements_workbench_check" CHECK ("workbench" IN ('ic', 'cy', 'jm'))
);

-- CreateTable
CREATE TABLE "business"."projects" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "projects_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "business"."assets" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "assets_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "workbench_entitlements_workspace_id_owner_namespace_workbench_key" ON "business"."workbench_entitlements"("workspace_id", "owner_namespace", "workbench");

-- CreateIndex
CREATE INDEX "workbench_entitlements_workspace_id_owner_namespace_idx" ON "business"."workbench_entitlements"("workspace_id", "owner_namespace");

-- CreateIndex
CREATE INDEX "projects_workspace_id_owner_namespace_idx" ON "business"."projects"("workspace_id", "owner_namespace");

-- CreateIndex
CREATE INDEX "assets_workspace_id_owner_namespace_idx" ON "business"."assets"("workspace_id", "owner_namespace");

-- Runtime roles receive DML only on the table owned by their module.
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."workbench_entitlements" TO "identity_app";
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."projects" TO "project_app";
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."assets" TO "assets_app";
