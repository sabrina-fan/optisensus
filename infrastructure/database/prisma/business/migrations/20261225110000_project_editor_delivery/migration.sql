-- CreateTable
CREATE TABLE "business"."project_handoffs" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "source_kind" TEXT NOT NULL,
    "source_id" TEXT NOT NULL,
    "source_version" INTEGER NOT NULL,
    "source_title" TEXT NOT NULL,
    "source_project_id" TEXT NOT NULL,
    "source_asset_id" TEXT NOT NULL,
    "source_version_id" TEXT NOT NULL,
    "source_file_name" TEXT NOT NULL,
    "source_asset_json" JSONB NOT NULL,
    "target_project_id" TEXT NOT NULL,
    "target_project_name" TEXT NOT NULL,
    "metadata_json" JSONB NOT NULL,
    "created_by_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "project_handoffs_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "project_handoffs_workbench_check" CHECK ("workbench" = 'cy'),
    CONSTRAINT "project_handoffs_source_kind_check" CHECK ("source_kind" IN ('auto-edit', 'book-draft')),
    CONSTRAINT "project_handoffs_source_version_check" CHECK ("source_version" >= 1),
    CONSTRAINT "project_handoffs_source_id_check" CHECK (char_length("source_id") BETWEEN 1 AND 128),
    CONSTRAINT "project_handoffs_source_title_check" CHECK (char_length("source_title") BETWEEN 1 AND 200),
    CONSTRAINT "project_handoffs_target_name_check" CHECK (char_length("target_project_name") BETWEEN 1 AND 200),
    CONSTRAINT "project_handoffs_creator_check" CHECK (char_length("created_by_user_id") BETWEEN 1 AND 128)
);

-- CreateTable
CREATE TABLE "business"."project_exports" (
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
    CONSTRAINT "project_exports_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "project_exports_workbench_check" CHECK ("workbench" = 'cy'),
    CONSTRAINT "project_exports_revision_check" CHECK ("revision" >= 0),
    CONSTRAINT "project_exports_creator_check" CHECK (char_length("created_by_user_id") BETWEEN 1 AND 128)
);

-- CreateTable
CREATE TABLE "business"."project_export_items" (
    "id" TEXT NOT NULL,
    "export_id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "file_name" TEXT NOT NULL,
    "content_type" TEXT NOT NULL,
    "byte_size" BIGINT,
    "sha256" TEXT,
    "platform_version_id" TEXT,
    "error_code" TEXT,
    "error_message" TEXT,
    "attempt_count" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "project_export_items_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "project_export_items_export_fkey" FOREIGN KEY ("export_id") REFERENCES "business"."project_exports"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "project_export_items_workbench_check" CHECK ("workbench" = 'cy'),
    CONSTRAINT "project_export_items_kind_check" CHECK ("kind" IN ('video', 'subtitle', 'project')),
    CONSTRAINT "project_export_items_status_check" CHECK ("status" IN ('pending', 'ready', 'failed')),
    CONSTRAINT "project_export_items_byte_size_check" CHECK ("byte_size" IS NULL OR "byte_size" >= 0),
    CONSTRAINT "project_export_items_attempts_check" CHECK ("attempt_count" >= 0),
    CONSTRAINT "project_export_items_file_name_check" CHECK (char_length("file_name") BETWEEN 1 AND 255)
);

-- CreateIndex
CREATE UNIQUE INDEX "project_handoffs_source_key"
ON "business"."project_handoffs"("workspace_id", "owner_namespace", "workbench", "source_kind", "source_id", "source_version");

-- CreateIndex
CREATE INDEX "project_handoffs_source_project_created_idx"
ON "business"."project_handoffs"("workspace_id", "owner_namespace", "workbench", "source_project_id", "created_at");

-- CreateIndex
CREATE INDEX "project_handoffs_target_project_created_idx"
ON "business"."project_handoffs"("workspace_id", "owner_namespace", "workbench", "target_project_id", "created_at");

-- CreateIndex
CREATE INDEX "project_exports_scope_created_idx"
ON "business"."project_exports"("workspace_id", "owner_namespace", "workbench", "project_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "project_export_items_export_kind_key"
ON "business"."project_export_items"("export_id", "kind");

-- CreateIndex
CREATE INDEX "project_export_items_scope_created_idx"
ON "business"."project_export_items"("workspace_id", "owner_namespace", "workbench", "project_id", "created_at");

-- Runtime role receives DML only on the tables owned by the project module.
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."project_handoffs" TO "project_app";
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."project_exports" TO "project_app";
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."project_export_items" TO "project_app";
