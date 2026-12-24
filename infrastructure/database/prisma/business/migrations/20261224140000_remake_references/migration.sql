-- CreateTable
CREATE TABLE "business"."remake_references" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "asset_id" TEXT NOT NULL,
    "source_version_id" TEXT NOT NULL,
    "source_object_version" TEXT NOT NULL,
    "sha256" TEXT NOT NULL,
    "byte_size" BIGINT NOT NULL,
    "content_type" TEXT NOT NULL,
    "file_name" TEXT NOT NULL,
    "probe_json" JSONB NOT NULL,
    "created_by_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "remake_references_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "remake_references_workbench_check" CHECK ("workbench" = 'ic'),
    CONSTRAINT "remake_references_sha256_check" CHECK ("sha256" ~ '^[0-9a-f]{64}$'),
    CONSTRAINT "remake_references_byte_size_check" CHECK ("byte_size" > 0)
);

-- CreateIndex
CREATE UNIQUE INDEX "remake_references_source_key"
ON "business"."remake_references"("workspace_id", "owner_namespace", "project_id", "asset_id", "source_version_id");

-- CreateIndex
CREATE INDEX "remake_references_scope_idx"
ON "business"."remake_references"("workspace_id", "owner_namespace", "project_id", "created_at");

-- CreateTable
CREATE TABLE "business"."remake_frame_bases" (
    "id" TEXT NOT NULL,
    "reference_id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "request_key" TEXT NOT NULL,
    "requested_time" TEXT NOT NULL,
    "selection_json" JSONB NOT NULL,
    "request_json" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "task_id" TEXT NOT NULL,
    "intent_key" TEXT NOT NULL,
    "task_status" TEXT NOT NULL,
    "execution_id" TEXT,
    "usage_id" TEXT,
    "result_json" JSONB,
    "error_json" JSONB,
    "created_by_user_id" TEXT NOT NULL,
    "verified_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "remake_frame_bases_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "remake_frame_bases_workbench_check" CHECK ("workbench" = 'ic'),
    CONSTRAINT "remake_frame_bases_request_key_check" CHECK ("request_key" ~ '^[A-Za-z0-9._:-]{1,64}$'),
    CONSTRAINT "remake_frame_bases_status_check" CHECK ("status" IN ('pending', 'ready', 'rejected')),
    CONSTRAINT "remake_frame_bases_result_check" CHECK (
        ("status" = 'ready' AND "result_json" IS NOT NULL AND "error_json" IS NULL AND "verified_at" IS NOT NULL)
        OR ("status" <> 'ready' AND "result_json" IS NULL)
    )
);

-- CreateIndex
CREATE UNIQUE INDEX "remake_frame_bases_reference_key_key"
ON "business"."remake_frame_bases"("reference_id", "request_key");

-- CreateIndex
CREATE INDEX "remake_frame_bases_scope_idx"
ON "business"."remake_frame_bases"("workspace_id", "owner_namespace", "project_id", "reference_id", "created_at");

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."remake_references" TO "canvas_app";
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."remake_frame_bases" TO "canvas_app";
