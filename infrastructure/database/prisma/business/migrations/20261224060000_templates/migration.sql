-- CreateTable
CREATE TABLE "business"."templates" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'active',
    "latest_version" INTEGER NOT NULL DEFAULT 1,
    "created_by_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "templates_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "templates_workbench_check" CHECK ("workbench" IN ('ic', 'cy', 'jm')),
    CONSTRAINT "templates_kind_check" CHECK ("kind" IN ('workflow', 'editing-style', 'narration')),
    CONSTRAINT "templates_status_check" CHECK ("status" IN ('active', 'retired')),
    CONSTRAINT "templates_latest_version_check" CHECK ("latest_version" >= 1)
);

-- CreateTable
CREATE TABLE "business"."template_versions" (
    "id" TEXT NOT NULL,
    "template_id" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "snapshot" JSONB NOT NULL,
    "snapshot_hash" TEXT NOT NULL,
    "created_by_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "template_versions_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "template_versions_version_check" CHECK ("version" >= 1),
    CONSTRAINT "template_versions_template_id_fkey" FOREIGN KEY ("template_id") REFERENCES "business"."templates"("id") ON DELETE RESTRICT
);

-- CreateIndex
CREATE INDEX "templates_workspace_id_owner_namespace_workbench_kind_idx"
ON "business"."templates"("workspace_id", "owner_namespace", "workbench", "kind");

-- CreateIndex
CREATE INDEX "templates_owner_namespace_workbench_kind_status_idx"
ON "business"."templates"("owner_namespace", "workbench", "kind", "status");

-- CreateIndex
CREATE UNIQUE INDEX "templates_active_name_key"
ON "business"."templates"("owner_namespace", "workbench", "kind", "name")
WHERE "status" = 'active';

-- CreateIndex
CREATE UNIQUE INDEX "template_versions_template_id_version_key"
ON "business"."template_versions"("template_id", "version");

-- CreateIndex
CREATE INDEX "template_versions_template_id_created_at_idx"
ON "business"."template_versions"("template_id", "created_at");

-- Runtime role receives DML only on the tables owned by the templates module.
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."templates" TO "templates_app";
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."template_versions" TO "templates_app";
