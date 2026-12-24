-- CreateTable
CREATE TABLE "business"."import_preflights" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "created_by_user_id" TEXT NOT NULL,
    "archive_sha256" TEXT NOT NULL,
    "archive_byte_size" BIGINT NOT NULL,
    "archive_file_name" TEXT NOT NULL,
    "format" TEXT NOT NULL,
    "format_version" INTEGER NOT NULL,
    "manifest_hash" TEXT NOT NULL,
    "include_account_data" BOOLEAN NOT NULL DEFAULT false,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "report" JSONB NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "import_preflights_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "import_preflights_workbench_check" CHECK ("workbench" IN ('ic', 'cy', 'jm')),
    CONSTRAINT "import_preflights_format_check" CHECK ("format" IN ('infinite-canvas', 'cy-book', 'jm-task')),
    CONSTRAINT "import_preflights_status_check" CHECK ("status" IN ('pending', 'processing', 'completed')),
    CONSTRAINT "import_preflights_format_version_check" CHECK ("format_version" >= 1),
    CONSTRAINT "import_preflights_archive_sha256_check" CHECK ("archive_sha256" ~ '^[a-f0-9]{64}$'),
    CONSTRAINT "import_preflights_manifest_hash_check" CHECK ("manifest_hash" ~ '^[a-f0-9]{64}$'),
    CONSTRAINT "import_preflights_archive_byte_size_check" CHECK ("archive_byte_size" > 0),
    CONSTRAINT "import_preflights_archive_file_name_check" CHECK (char_length("archive_file_name") BETWEEN 1 AND 255)
);

-- CreateTable
CREATE TABLE "business"."project_imports" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "preflight_id" TEXT NOT NULL,
    "archive_sha256" TEXT NOT NULL,
    "archive_byte_size" BIGINT NOT NULL,
    "format" TEXT NOT NULL,
    "format_version" INTEGER NOT NULL,
    "source_project_id" TEXT NOT NULL,
    "source_version" TEXT NOT NULL,
    "source_digest" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "snapshot" JSONB NOT NULL,
    "report" JSONB NOT NULL,
    "created_by_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "project_imports_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "project_imports_workbench_check" CHECK ("workbench" IN ('ic', 'cy', 'jm')),
    CONSTRAINT "project_imports_format_check" CHECK ("format" IN ('infinite-canvas', 'cy-book', 'jm-task')),
    CONSTRAINT "project_imports_format_version_check" CHECK ("format_version" >= 1),
    CONSTRAINT "project_imports_archive_sha256_check" CHECK ("archive_sha256" ~ '^[a-f0-9]{64}$'),
    CONSTRAINT "project_imports_source_digest_check" CHECK ("source_digest" ~ '^[a-f0-9]{64}$'),
    CONSTRAINT "project_imports_archive_byte_size_check" CHECK ("archive_byte_size" > 0),
    CONSTRAINT "project_imports_source_project_id_check" CHECK (char_length("source_project_id") BETWEEN 1 AND 128 AND char_length(btrim("source_project_id")) > 0),
    CONSTRAINT "project_imports_source_version_check" CHECK (char_length("source_version") BETWEEN 1 AND 200 AND char_length(btrim("source_version")) > 0),
    CONSTRAINT "project_imports_name_check" CHECK (char_length("name") BETWEEN 1 AND 200 AND char_length(btrim("name")) > 0)
);

-- CreateIndex
CREATE INDEX "import_preflights_workspace_id_owner_namespace_workbench_status_idx"
ON "business"."import_preflights"("workspace_id", "owner_namespace", "workbench", "status");

-- CreateIndex
CREATE UNIQUE INDEX "project_imports_workspace_owner_workbench_source_key"
ON "business"."project_imports"("workspace_id", "owner_namespace", "workbench", "source_project_id", "source_version");

-- CreateIndex
CREATE UNIQUE INDEX "project_imports_project_id_key"
ON "business"."project_imports"("project_id");

-- CreateIndex
CREATE INDEX "project_imports_preflight_id_idx"
ON "business"."project_imports"("preflight_id");

-- CreateIndex
CREATE INDEX "project_imports_workspace_id_owner_namespace_workbench_created_at_idx"
ON "business"."project_imports"("workspace_id", "owner_namespace", "workbench", "created_at");

-- Runtime role receives DML only on the tables owned by the imports module.
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."import_preflights" TO "imports_app";
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."project_imports" TO "imports_app";
