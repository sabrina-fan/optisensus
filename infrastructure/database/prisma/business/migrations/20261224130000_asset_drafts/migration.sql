-- CreateTable
CREATE TABLE "business"."asset_drafts" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "current_version" INTEGER NOT NULL DEFAULT 1,
    "published_version" INTEGER,
    "published_at" TIMESTAMP(3),
    "authorization_state" TEXT NOT NULL DEFAULT 'active',
    "authorization_expires_at" TIMESTAMP(3) NOT NULL,
    "created_by_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "asset_drafts_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "asset_drafts_workbench_check" CHECK ("workbench" IN ('ic', 'cy', 'jm')),
    CONSTRAINT "asset_drafts_title_check" CHECK (char_length("title") BETWEEN 1 AND 120 AND char_length(btrim("title")) > 0),
    CONSTRAINT "asset_drafts_version_check" CHECK ("current_version" >= 1),
    CONSTRAINT "asset_drafts_published_check" CHECK (
        ("published_version" IS NULL AND "published_at" IS NULL)
        OR ("published_version" IS NOT NULL AND "published_at" IS NOT NULL
            AND "published_version" >= 1 AND "published_version" <= "current_version")
    ),
    CONSTRAINT "asset_drafts_authorization_state_check" CHECK ("authorization_state" IN ('active', 'expired'))
);

-- CreateIndex
CREATE INDEX "asset_drafts_scope_updated_idx"
ON "business"."asset_drafts"("workspace_id", "owner_namespace", "workbench", "project_id", "updated_at");

-- CreateTable
CREATE TABLE "business"."asset_draft_versions" (
    "id" TEXT NOT NULL,
    "draft_id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "created_by_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "asset_draft_versions_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "asset_draft_versions_workbench_check" CHECK ("workbench" IN ('ic', 'cy', 'jm')),
    CONSTRAINT "asset_draft_versions_version_check" CHECK ("version" >= 1),
    CONSTRAINT "asset_draft_versions_title_check" CHECK (char_length("title") BETWEEN 1 AND 120 AND char_length(btrim("title")) > 0),
    CONSTRAINT "asset_draft_versions_text_check" CHECK (char_length("text") <= 20000)
);

-- CreateIndex
CREATE UNIQUE INDEX "asset_draft_versions_draft_version_key"
ON "business"."asset_draft_versions"("draft_id", "version");

-- CreateIndex
CREATE INDEX "asset_draft_versions_scope_idx"
ON "business"."asset_draft_versions"("workspace_id", "owner_namespace", "workbench", "project_id", "draft_id");

-- CreateTable
CREATE TABLE "business"."asset_draft_references" (
    "id" TEXT NOT NULL,
    "draft_id" TEXT NOT NULL,
    "draft_version_id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "asset_id" TEXT NOT NULL,
    "reference_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "asset_draft_references_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "asset_draft_references_workbench_check" CHECK ("workbench" IN ('ic', 'cy', 'jm')),
    CONSTRAINT "asset_draft_references_position_check" CHECK ("position" >= 0)
);

-- CreateIndex
CREATE UNIQUE INDEX "asset_draft_references_version_position_key"
ON "business"."asset_draft_references"("draft_version_id", "position");

-- CreateIndex
CREATE UNIQUE INDEX "asset_draft_references_version_asset_key"
ON "business"."asset_draft_references"("draft_version_id", "asset_id");

-- CreateIndex
CREATE INDEX "asset_draft_references_scope_idx"
ON "business"."asset_draft_references"("workspace_id", "owner_namespace", "workbench", "project_id", "draft_id");

-- CreateTable
CREATE TABLE "business"."asset_draft_render_requests" (
    "id" TEXT NOT NULL,
    "draft_id" TEXT NOT NULL,
    "draft_version_id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "request_key" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'queued',
    "created_by_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "asset_draft_render_requests_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "asset_draft_render_requests_workbench_check" CHECK ("workbench" IN ('ic', 'cy', 'jm')),
    CONSTRAINT "asset_draft_render_requests_key_check" CHECK ("request_key" ~ '^[A-Za-z0-9._:-]{1,64}$'),
    CONSTRAINT "asset_draft_render_requests_status_check" CHECK ("status" IN ('queued', 'cancelled'))
);

-- CreateIndex
CREATE UNIQUE INDEX "asset_draft_render_requests_draft_key_key"
ON "business"."asset_draft_render_requests"("draft_id", "request_key");

-- CreateIndex
CREATE INDEX "asset_draft_render_requests_scope_idx"
ON "business"."asset_draft_render_requests"("workspace_id", "owner_namespace", "workbench", "project_id", "draft_id");

-- Draft references created while the platform is unavailable queue an idempotent hold acquisition.
ALTER TABLE "business"."asset_hold_outbox"
DROP CONSTRAINT "asset_hold_outbox_operation_check";
ALTER TABLE "business"."asset_hold_outbox"
ADD CONSTRAINT "asset_hold_outbox_operation_check"
CHECK ("operation" IN ('release', 'acquire'));

-- Runtime role receives DML only on the tables owned by the assets module.
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."asset_drafts" TO "assets_app";
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."asset_draft_versions" TO "assets_app";
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."asset_draft_references" TO "assets_app";
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."asset_draft_render_requests" TO "assets_app";
