-- CreateTable
CREATE TABLE "business"."personal_assets" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "content" TEXT,
    "asset_version_id" TEXT,
    "tags" JSONB NOT NULL,
    "category" TEXT,
    "source" TEXT,
    "metadata" JSONB,
    "status" TEXT NOT NULL DEFAULT 'active',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),
    CONSTRAINT "personal_assets_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "personal_assets_workbench_check" CHECK ("workbench" IN ('ic', 'cy', 'jm')),
    CONSTRAINT "personal_assets_kind_check" CHECK ("kind" IN ('text', 'image', 'video', 'audio')),
    CONSTRAINT "personal_assets_status_check" CHECK ("status" IN ('active', 'deleted')),
    CONSTRAINT "personal_assets_title_check" CHECK (char_length("title") BETWEEN 1 AND 200 AND char_length(btrim("title")) > 0),
    CONSTRAINT "personal_assets_version_check" CHECK (
        ("kind" = 'text' AND "content" IS NOT NULL AND "asset_version_id" IS NULL)
        OR ("kind" IN ('image', 'video', 'audio') AND "asset_version_id" IS NOT NULL)
    )
);

-- CreateIndex
CREATE INDEX "personal_assets_scope_user_status_idx"
ON "business"."personal_assets"("workspace_id", "owner_namespace", "workbench", "user_id", "status");

-- CreateIndex
CREATE INDEX "personal_assets_scope_user_version_idx"
ON "business"."personal_assets"("workspace_id", "owner_namespace", "workbench", "user_id", "asset_version_id");

-- CreateTable
CREATE TABLE "business"."personal_asset_versions" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "asset_version_id" TEXT NOT NULL,
    "platform_upload_id" TEXT,
    "sha256" TEXT NOT NULL,
    "byte_size" BIGINT NOT NULL,
    "content_type" TEXT NOT NULL,
    "file_name" TEXT NOT NULL,
    "width" INTEGER,
    "height" INTEGER,
    "duration_ms" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "personal_asset_versions_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "personal_asset_versions_workbench_check" CHECK ("workbench" IN ('ic', 'cy', 'jm')),
    CONSTRAINT "personal_asset_versions_sha256_check" CHECK ("sha256" ~ '^[0-9a-f]{64}$'),
    CONSTRAINT "personal_asset_versions_size_check" CHECK ("byte_size" >= 0)
);

-- CreateIndex
CREATE UNIQUE INDEX "personal_asset_versions_scope_version_key"
ON "business"."personal_asset_versions"("workspace_id", "owner_namespace", "workbench", "user_id", "asset_version_id");

-- CreateIndex
CREATE INDEX "personal_asset_versions_scope_sha_idx"
ON "business"."personal_asset_versions"("workspace_id", "owner_namespace", "workbench", "user_id", "sha256");

-- CreateTable
CREATE TABLE "business"."personal_asset_references" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "entry_id" TEXT NOT NULL,
    "asset_version_id" TEXT,
    "target" TEXT NOT NULL,
    "holder_id" TEXT NOT NULL,
    "state" TEXT NOT NULL DEFAULT 'active',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "personal_asset_references_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "personal_asset_references_workbench_check" CHECK ("workbench" IN ('ic', 'cy', 'jm')),
    CONSTRAINT "personal_asset_references_state_check" CHECK ("state" IN ('active', 'released')),
    CONSTRAINT "personal_asset_references_target_check" CHECK (char_length("target") BETWEEN 1 AND 200 AND char_length(btrim("target")) > 0)
);

-- CreateIndex
CREATE UNIQUE INDEX "personal_asset_references_scope_target_key"
ON "business"."personal_asset_references"("workspace_id", "owner_namespace", "workbench", "user_id", "entry_id", "target");

-- CreateIndex
CREATE UNIQUE INDEX "personal_asset_references_holder_id_key"
ON "business"."personal_asset_references"("holder_id");

-- CreateIndex
CREATE INDEX "personal_asset_references_scope_entry_idx"
ON "business"."personal_asset_references"("workspace_id", "owner_namespace", "workbench", "user_id", "entry_id");

-- CreateTable
CREATE TABLE "business"."personal_asset_sync_states" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 0,
    "digest" TEXT NOT NULL,
    "entry_count" INTEGER NOT NULL DEFAULT 0,
    "receipt_id" TEXT,
    "saved_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "personal_asset_sync_states_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "personal_asset_sync_states_workbench_check" CHECK ("workbench" IN ('ic', 'cy', 'jm')),
    CONSTRAINT "personal_asset_sync_states_revision_check" CHECK ("revision" >= 0),
    CONSTRAINT "personal_asset_sync_states_digest_check" CHECK ("digest" ~ '^[0-9a-f]{64}$'),
    CONSTRAINT "personal_asset_sync_states_count_check" CHECK ("entry_count" >= 0)
);

-- CreateIndex
CREATE UNIQUE INDEX "personal_asset_sync_states_scope_user_key"
ON "business"."personal_asset_sync_states"("workspace_id", "owner_namespace", "workbench", "user_id");

-- Grants
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."personal_assets" TO "assets_app";
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."personal_asset_versions" TO "assets_app";
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."personal_asset_references" TO "assets_app";
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."personal_asset_sync_states" TO "assets_app";
