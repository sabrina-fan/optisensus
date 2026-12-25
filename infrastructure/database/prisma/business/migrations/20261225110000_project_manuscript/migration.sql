-- CreateTable
CREATE TABLE "business"."project_manuscript_revisions" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "snapshot_json" JSONB NOT NULL,
    "summary_json" JSONB NOT NULL,
    "created_by_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "project_manuscript_revisions_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "project_manuscript_revisions_workbench_check" CHECK ("workbench" = 'cy'),
    CONSTRAINT "project_manuscript_revisions_revision_check" CHECK ("revision" >= 0),
    CONSTRAINT "project_manuscript_revisions_creator_check" CHECK (char_length("created_by_user_id") BETWEEN 1 AND 128)
);

-- CreateIndex
CREATE UNIQUE INDEX "project_manuscript_revisions_scope_revision_key"
ON "business"."project_manuscript_revisions"("workspace_id", "owner_namespace", "workbench", "project_id", "revision");

-- CreateIndex
CREATE INDEX "project_manuscript_revisions_scope_created_idx"
ON "business"."project_manuscript_revisions"("workspace_id", "owner_namespace", "workbench", "project_id", "created_at");

-- Runtime role receives DML only on the tables owned by the project module.
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."project_manuscript_revisions" TO "project_app";
