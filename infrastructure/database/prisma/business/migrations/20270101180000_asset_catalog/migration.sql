CREATE TABLE "business"."asset_catalog_entries" (
    "id" TEXT PRIMARY KEY,
    "user_id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "request_id" TEXT NOT NULL,
    "request_digest" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "category" TEXT,
    "content" TEXT,
    "asset_version_id" TEXT,
    "source" JSONB NOT NULL,
    "rights" JSONB NOT NULL,
    "publication_id" TEXT,
    "status" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK ("status" IN ('active', 'removed'))
);
CREATE UNIQUE INDEX "asset_catalog_entries_user_id_request_id_key" ON "business"."asset_catalog_entries" ("user_id", "request_id");
CREATE INDEX "asset_catalog_entries_user_id_status_idx" ON "business"."asset_catalog_entries" ("user_id", "status");
CREATE INDEX "asset_catalog_entries_publication_id_idx" ON "business"."asset_catalog_entries" ("publication_id");
GRANT SELECT, UPDATE, INSERT ON TABLE "business"."asset_catalog_entries" TO "assets_app";

CREATE TABLE "business"."asset_catalog_publications" (
    "id" TEXT PRIMARY KEY,
    "user_id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "request_id" TEXT NOT NULL,
    "request_digest" TEXT NOT NULL,
    "entry_id" TEXT NOT NULL,
    "version" TEXT NOT NULL,
    "snapshot" JSONB NOT NULL,
    "rights" JSONB NOT NULL,
    "source_digest" TEXT NOT NULL,
    "withdrawn_at" TIMESTAMPTZ(3),
    "status" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK ("status" IN ('active', 'withdrawn')),
    CHECK (("status" = 'withdrawn') = ("withdrawn_at" IS NOT NULL))
);
CREATE UNIQUE INDEX "asset_catalog_publications_user_id_request_id_key" ON "business"."asset_catalog_publications" ("user_id", "request_id");
CREATE INDEX "asset_catalog_publications_user_id_status_idx" ON "business"."asset_catalog_publications" ("user_id", "status");
CREATE INDEX "asset_catalog_publications_status_created_at_idx" ON "business"."asset_catalog_publications" ("status", "created_at");
CREATE UNIQUE INDEX "asset_catalog_active_version" ON "business"."asset_catalog_publications" ("entry_id", "version") WHERE "status" = 'active';
GRANT SELECT, UPDATE, INSERT ON TABLE "business"."asset_catalog_publications" TO "assets_app";
