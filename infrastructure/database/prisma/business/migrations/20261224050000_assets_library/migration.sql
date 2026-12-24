-- AlterTable
ALTER TABLE "business"."assets" ADD COLUMN "project_id" TEXT;
ALTER TABLE "business"."assets" ADD COLUMN "category" TEXT NOT NULL DEFAULT 'image';
ALTER TABLE "business"."assets" ADD COLUMN "purpose" TEXT NOT NULL DEFAULT 'reference';
ALTER TABLE "business"."assets" ADD COLUMN "status" TEXT NOT NULL DEFAULT 'active';
ALTER TABLE "business"."assets" ADD COLUMN "current_version_link_id" TEXT;

ALTER TABLE "business"."assets"
    ADD CONSTRAINT "assets_category_check" CHECK ("category" IN ('image', 'video', 'audio', 'document', 'other'));
ALTER TABLE "business"."assets"
    ADD CONSTRAINT "assets_purpose_check" CHECK ("purpose" IN ('reference', 'source', 'cover', 'output'));
ALTER TABLE "business"."assets"
    ADD CONSTRAINT "assets_status_check" CHECK ("status" IN ('active', 'deleted'));

-- CreateTable
CREATE TABLE "business"."asset_upload_intents" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "created_by_user_id" TEXT NOT NULL,
    "file_name" TEXT NOT NULL,
    "content_type" TEXT NOT NULL,
    "byte_size" BIGINT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "asset_id" TEXT,
    "platform_version_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "asset_upload_intents_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "asset_upload_intents_byte_size_check" CHECK ("byte_size" > 0),
    CONSTRAINT "asset_upload_intents_status_check" CHECK ("status" IN ('pending', 'registered')),
    CONSTRAINT "asset_upload_intents_workbench_check" CHECK ("workbench" IN ('ic', 'cy', 'jm'))
);

CREATE TABLE "business"."asset_version_links" (
    "id" TEXT NOT NULL,
    "asset_id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "platform_version_id" TEXT NOT NULL,
    "platform_upload_id" TEXT,
    "sha256" TEXT NOT NULL,
    "byte_size" BIGINT NOT NULL,
    "content_type" TEXT NOT NULL,
    "file_name" TEXT NOT NULL,
    "version_number" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "asset_version_links_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "asset_version_links_sha256_check" CHECK ("sha256" ~ '^[a-f0-9]{64}$'),
    CONSTRAINT "asset_version_links_byte_size_check" CHECK ("byte_size" > 0),
    CONSTRAINT "asset_version_links_version_number_check" CHECK ("version_number" >= 1)
);

CREATE TABLE "business"."asset_references" (
    "id" TEXT NOT NULL,
    "asset_id" TEXT NOT NULL,
    "version_link_id" TEXT NOT NULL,
    "platform_version_id" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "holder_id" TEXT NOT NULL,
    "state" TEXT NOT NULL DEFAULT 'active',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "asset_references_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "asset_references_state_check" CHECK ("state" IN ('active', 'pending_hold', 'needs_reselect', 'released')),
    CONSTRAINT "asset_references_holder_check" CHECK (length(btrim("holder_id")) > 0)
);

CREATE TABLE "business"."asset_hold_outbox" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "platform_version_id" TEXT NOT NULL,
    "holder_id" TEXT NOT NULL,
    "operation" TEXT NOT NULL DEFAULT 'release',
    "status" TEXT NOT NULL DEFAULT 'pending',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "completed_at" TIMESTAMP(3),
    CONSTRAINT "asset_hold_outbox_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "asset_hold_outbox_operation_check" CHECK ("operation" IN ('release')),
    CONSTRAINT "asset_hold_outbox_status_check" CHECK ("status" IN ('pending', 'done')),
    CONSTRAINT "asset_hold_outbox_attempts_check" CHECK ("attempts" >= 0)
);

-- CreateIndex
CREATE INDEX "assets_workspace_id_owner_namespace_project_id_idx" ON "business"."assets"("workspace_id", "owner_namespace", "project_id");

CREATE INDEX "asset_upload_intents_workspace_id_owner_namespace_project_id_idx" ON "business"."asset_upload_intents"("workspace_id", "owner_namespace", "project_id");
CREATE INDEX "asset_upload_intents_workspace_id_owner_namespace_status_idx" ON "business"."asset_upload_intents"("workspace_id", "owner_namespace", "status");

CREATE UNIQUE INDEX "asset_version_links_platform_version_id_key" ON "business"."asset_version_links"("platform_version_id");
CREATE UNIQUE INDEX "asset_version_links_asset_id_version_number_key" ON "business"."asset_version_links"("asset_id", "version_number");
CREATE INDEX "asset_version_links_workspace_id_owner_namespace_sha256_idx" ON "business"."asset_version_links"("workspace_id", "owner_namespace", "sha256");
CREATE INDEX "asset_version_links_workspace_id_owner_namespace_idx" ON "business"."asset_version_links"("workspace_id", "owner_namespace");

CREATE UNIQUE INDEX "asset_references_holder_id_key" ON "business"."asset_references"("holder_id");
CREATE UNIQUE INDEX "asset_references_project_id_asset_id_key" ON "business"."asset_references"("project_id", "asset_id");
CREATE INDEX "asset_references_workspace_id_owner_namespace_project_id_idx" ON "business"."asset_references"("workspace_id", "owner_namespace", "project_id");
CREATE INDEX "asset_references_platform_version_id_idx" ON "business"."asset_references"("platform_version_id");

CREATE INDEX "asset_hold_outbox_workspace_id_owner_namespace_status_idx" ON "business"."asset_hold_outbox"("workspace_id", "owner_namespace", "status");
CREATE INDEX "asset_hold_outbox_status_created_at_idx" ON "business"."asset_hold_outbox"("status", "created_at");

-- Runtime roles receive DML only on the table owned by their module.
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."asset_upload_intents" TO "assets_app";
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."asset_version_links" TO "assets_app";
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."asset_references" TO "assets_app";
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."asset_hold_outbox" TO "assets_app";
