-- CreateTable
CREATE TABLE "business"."delivery_archives" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "archive_date" TEXT NOT NULL,
    "archive_key" TEXT,
    "request_hash" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "created_by_user_id" TEXT NOT NULL,
    "manifest" JSONB,
    "manifest_sha256" TEXT,
    "generated_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "delivery_archives_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "delivery_archives_workbench_check" CHECK ("workbench" IN ('ic', 'cy', 'jm')),
    CONSTRAINT "delivery_archives_archive_date_check" CHECK ("archive_date" ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
    CONSTRAINT "delivery_archives_archive_key_check" CHECK (
        "archive_key" IS NULL OR char_length("archive_key") BETWEEN 1 AND 128
    ),
    CONSTRAINT "delivery_archives_request_hash_check" CHECK ("request_hash" ~ '^[0-9a-f]{64}$'),
    CONSTRAINT "delivery_archives_status_check" CHECK ("status" IN ('archiving', 'partial_failure', 'complete')),
    CONSTRAINT "delivery_archives_manifest_state_check" CHECK (
        ("status" = 'complete' AND "manifest" IS NOT NULL AND "manifest_sha256" IS NOT NULL AND "generated_at" IS NOT NULL)
        OR ("status" IN ('archiving', 'partial_failure') AND "manifest" IS NULL AND "manifest_sha256" IS NULL AND "generated_at" IS NULL)
    ),
    CONSTRAINT "delivery_archives_manifest_sha256_check" CHECK (
        "manifest_sha256" IS NULL OR "manifest_sha256" ~ '^[0-9a-f]{64}$'
    )
);

-- CreateIndex
CREATE UNIQUE INDEX "delivery_archives_workspace_id_owner_namespace_workbench_proj_key"
ON "business"."delivery_archives"("workspace_id", "owner_namespace", "workbench", "project_id", "archive_key");

-- CreateIndex
CREATE INDEX "delivery_archives_workspace_id_owner_namespace_workbench_proj_idx"
ON "business"."delivery_archives"("workspace_id", "owner_namespace", "workbench", "project_id", "archive_date");

-- CreateTable
CREATE TABLE "business"."delivery_items" (
    "id" TEXT NOT NULL,
    "archive_id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "item_key" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "file_name" TEXT NOT NULL,
    "content_type" TEXT NOT NULL,
    "byte_size" BIGINT NOT NULL,
    "sha256" TEXT NOT NULL,
    "content" BYTEA,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "platform_version_id" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "last_error_code" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "delivery_items_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "delivery_items_workbench_check" CHECK ("workbench" IN ('ic', 'cy', 'jm')),
    CONSTRAINT "delivery_items_kind_check" CHECK (
        ("workbench" = 'ic' AND "kind" IN ('canvas', 'media', 'scene'))
        OR ("workbench" = 'cy' AND "kind" IN ('video', 'subtitle', 'project'))
        OR ("workbench" = 'jm' AND "kind" IN ('segment', 'final', 'draft'))
    ),
    CONSTRAINT "delivery_items_position_check" CHECK ("position" >= 0),
    CONSTRAINT "delivery_items_item_key_check" CHECK ("item_key" ~ '^[A-Za-z0-9._:-]{1,64}$'),
    CONSTRAINT "delivery_items_byte_size_check" CHECK ("byte_size" > 0),
    CONSTRAINT "delivery_items_sha256_check" CHECK ("sha256" ~ '^[0-9a-f]{64}$'),
    CONSTRAINT "delivery_items_status_check" CHECK ("status" IN ('pending', 'uploaded', 'failed')),
    CONSTRAINT "delivery_items_uploaded_version_check" CHECK ("status" <> 'uploaded' OR "platform_version_id" IS NOT NULL),
    CONSTRAINT "delivery_items_uploaded_content_check" CHECK ("status" <> 'uploaded' OR "content" IS NULL),
    CONSTRAINT "delivery_items_attempts_check" CHECK ("attempts" >= 0)
);

-- CreateIndex
CREATE UNIQUE INDEX "delivery_items_archive_id_item_key_key"
ON "business"."delivery_items"("archive_id", "item_key");

-- CreateIndex
CREATE UNIQUE INDEX "delivery_items_archive_id_position_key"
ON "business"."delivery_items"("archive_id", "position");

-- CreateIndex
CREATE INDEX "delivery_items_workspace_id_owner_namespace_workbench_project_idx"
ON "business"."delivery_items"("workspace_id", "owner_namespace", "workbench", "project_id", "archive_id");

-- CreateTable
CREATE TABLE "business"."delivery_download_grants" (
    "id" TEXT NOT NULL,
    "archive_id" TEXT NOT NULL,
    "item_id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "platform_version_id" TEXT NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "created_by_user_id" TEXT NOT NULL,
    "renewed_from_grant_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "delivery_download_grants_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "delivery_download_grants_workbench_check" CHECK ("workbench" IN ('ic', 'cy', 'jm')),
    CONSTRAINT "delivery_download_grants_renewed_check" CHECK (
        "renewed_from_grant_id" IS NULL OR "renewed_from_grant_id" <> "id"
    )
);

-- CreateIndex
CREATE INDEX "delivery_download_grants_archive_id_item_id_idx"
ON "business"."delivery_download_grants"("archive_id", "item_id");

-- CreateIndex
CREATE INDEX "delivery_download_grants_workspace_id_owner_namespace_workbench_idx"
ON "business"."delivery_download_grants"("workspace_id", "owner_namespace", "workbench", "project_id");

-- Runtime role receives DML only on the tables owned by the delivery module.
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."delivery_archives" TO "delivery_app";
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."delivery_items" TO "delivery_app";
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."delivery_download_grants" TO "delivery_app";
