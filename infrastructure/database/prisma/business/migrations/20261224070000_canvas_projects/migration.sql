-- CreateTable
CREATE TABLE "business"."canvas_projects" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'active',
    "version" INTEGER NOT NULL DEFAULT 1,
    "document" JSONB NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),
    CONSTRAINT "canvas_projects_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "canvas_projects_workbench_check" CHECK ("workbench" = 'ic'),
    CONSTRAINT "canvas_projects_status_check" CHECK ("status" IN ('active', 'deleted')),
    CONSTRAINT "canvas_projects_version_check" CHECK ("version" >= 1),
    CONSTRAINT "canvas_projects_name_check" CHECK (
        char_length("name") BETWEEN 1 AND 200 AND char_length(btrim("name")) > 0
    ),
    CONSTRAINT "canvas_projects_deleted_at_check" CHECK (
        ("status" = 'active' AND "deleted_at" IS NULL)
        OR ("status" = 'deleted' AND "deleted_at" IS NOT NULL)
    )
);

-- CreateIndex
CREATE INDEX "canvas_projects_workspace_id_owner_namespace_workbench_status_idx"
ON "business"."canvas_projects"("workspace_id", "owner_namespace", "workbench", "status");

-- CreateIndex
CREATE INDEX "canvas_projects_owner_namespace_workbench_status_idx"
ON "business"."canvas_projects"("owner_namespace", "workbench", "status");

-- Runtime role receives DML only on the table owned by the canvas module.
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."canvas_projects" TO "canvas_app";
