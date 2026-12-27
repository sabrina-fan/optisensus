CREATE TABLE "business"."bundle_batches" (
    "id" TEXT PRIMARY KEY CHECK (btrim("id") <> ''),
    "source" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "source_sha256" TEXT NOT NULL CHECK (btrim("source_sha256") <> ''),
    "version" INTEGER NOT NULL CHECK ("version" > 0),
    "status" TEXT NOT NULL CHECK ("status" IN ('active', 'superseded', 'withdrawn')),
    "created_by_user_id" TEXT NOT NULL CHECK (btrim("created_by_user_id") <> ''),
    "target_user_id" TEXT CHECK (btrim("target_user_id") <> ''),
    "report" JSONB NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "withdrawn_at" TIMESTAMP(3),
    "withdrawn_by_user_id" TEXT CHECK (btrim("withdrawn_by_user_id") <> ''),
    CHECK (("source" IN ('ic', 'cy', 'jm') AND "workbench" = "source")
        OR ("source" = 'tutorial' AND "workbench" = 'ic')),
    UNIQUE ("source", "version"),
    UNIQUE ("id", "workbench")
);

CREATE UNIQUE INDEX "bundle_batches_active_source_key"
    ON "business"."bundle_batches" ("source") WHERE "status" = 'active';

CREATE TABLE "business"."bundle_entries" (
    "id" TEXT PRIMARY KEY CHECK (btrim("id") <> ''),
    "batch_id" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "source_key" TEXT NOT NULL CHECK (btrim("source_key") <> ''),
    "kind" TEXT NOT NULL CHECK (btrim("kind") <> ''),
    "title" TEXT NOT NULL CHECK (btrim("title") <> ''),
    "owner_user_id" TEXT CHECK (btrim("owner_user_id") <> ''),
    "payload" JSONB NOT NULL,
    "media" JSONB NOT NULL CHECK (jsonb_typeof("media") = 'array'),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE ("batch_id", "source_key"),
    UNIQUE ("id", "workbench"),
    FOREIGN KEY ("batch_id", "workbench") REFERENCES "business"."bundle_batches" ("id", "workbench")
        ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE INDEX "bundle_entries_batch_id_workbench_owner_user_id_idx"
    ON "business"."bundle_entries" ("batch_id", "workbench", "owner_user_id");

CREATE TABLE "business"."bundle_copies" (
    "id" TEXT PRIMARY KEY CHECK (btrim("id") <> ''),
    "entry_id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL CHECK (btrim("workspace_id") <> ''),
    "owner_namespace" TEXT NOT NULL CHECK (btrim("owner_namespace") <> ''),
    "workbench" TEXT NOT NULL,
    "user_id" TEXT NOT NULL CHECK (btrim("user_id") <> ''),
    "request_id" TEXT NOT NULL CHECK (btrim("request_id") <> ''),
    "title" TEXT NOT NULL CHECK (btrim("title") <> ''),
    "payload" JSONB NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1 CHECK ("revision" > 0),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    UNIQUE ("owner_namespace", "user_id", "request_id"),
    FOREIGN KEY ("entry_id", "workbench") REFERENCES "business"."bundle_entries" ("id", "workbench")
        ON DELETE RESTRICT ON UPDATE RESTRICT
);

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."bundle_batches" TO "imports_app";
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."bundle_entries" TO "imports_app";
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."bundle_copies" TO "imports_app";
