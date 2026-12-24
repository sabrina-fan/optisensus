-- CreateTable
CREATE TABLE "business"."library_items" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "relative_path" TEXT NOT NULL,
    "file_name" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "book_id" TEXT,
    "sha256" TEXT NOT NULL,
    "byte_size" BIGINT NOT NULL,
    "content_type" TEXT NOT NULL,
    "take_key" TEXT NOT NULL,
    "duration_ms" INTEGER,
    "width" INTEGER,
    "height" INTEGER,
    "corrupt" BOOLEAN NOT NULL DEFAULT false,
    "asset_id" TEXT NOT NULL,
    "version_link_id" TEXT NOT NULL,
    "version_id" TEXT NOT NULL,
    "reference_id" TEXT NOT NULL,
    "created_by_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "library_items_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "library_items_id_check" CHECK ("id" ~ '^lit_[a-f0-9-]{36}$'),
    CONSTRAINT "library_items_workbench_check" CHECK ("workbench" = 'cy'),
    CONSTRAINT "library_items_relative_path_check" CHECK (
        char_length("relative_path") BETWEEN 1 AND 1024 AND char_length(btrim("relative_path")) > 0
    ),
    CONSTRAINT "library_items_file_name_check" CHECK (
        char_length("file_name") BETWEEN 1 AND 255 AND char_length(btrim("file_name")) > 0
    ),
    CONSTRAINT "library_items_kind_check" CHECK ("kind" IN ('video', 'image')),
    CONSTRAINT "library_items_category_check" CHECK (
        "category" IN (
            'hook', 'cat', 'dog', 'cover', 'flip', 'page', 'phone', 'keys', 'camera', 'life',
            'scratch', 'drink', 'play', 'catfood', 'dogfood', 'bed', 'cool', 'walk', 'buckle',
            'packing', 'conveyor'
        )
    ),
    CONSTRAINT "library_items_purpose_check" CHECK ("purpose" IN ('footage', 'material', 'cover', 'page')),
    CONSTRAINT "library_items_book_id_check" CHECK ("book_id" IS NULL OR "book_id" ~ '^[0-9a-f]{16}$'),
    CONSTRAINT "library_items_sha256_check" CHECK ("sha256" ~ '^[a-f0-9]{64}$'),
    CONSTRAINT "library_items_byte_size_check" CHECK ("byte_size" > 0 AND "byte_size" <= 300000000),
    CONSTRAINT "library_items_content_type_check" CHECK (
        "content_type" IN ('video/mp4', 'video/quicktime', 'video/webm', 'image/png', 'image/jpeg', 'image/webp')
    ),
    CONSTRAINT "library_items_take_key_check" CHECK ("take_key" ~ '^[a-f0-9]{24}$'),
    CONSTRAINT "library_items_duration_check" CHECK ("duration_ms" IS NULL OR "duration_ms" >= 0),
    CONSTRAINT "library_items_dimensions_check" CHECK (
        ("width" IS NULL OR "width" > 0) AND ("height" IS NULL OR "height" > 0)
    )
);

-- CreateTable
CREATE TABLE "business"."library_jobs" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "book_id" TEXT NOT NULL,
    "batch_id" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'pending',
    "owner_instance_id" TEXT NOT NULL,
    "shots" JSONB NOT NULL,
    "lease_expires_at" TIMESTAMP(3) NOT NULL,
    "created_by_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "committed_at" TIMESTAMP(3),
    "cancelled_at" TIMESTAMP(3),
    CONSTRAINT "library_jobs_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "library_jobs_id_check" CHECK ("id" ~ '^[A-Za-z0-9_-]{1,64}$'),
    CONSTRAINT "library_jobs_workbench_check" CHECK ("workbench" = 'cy'),
    CONSTRAINT "library_jobs_book_id_check" CHECK ("book_id" ~ '^[0-9a-f]{16}$'),
    CONSTRAINT "library_jobs_batch_id_check" CHECK (char_length("batch_id") <= 128),
    CONSTRAINT "library_jobs_status_check" CHECK ("status" IN ('pending', 'committed', 'cancelled', 'expired')),
    CONSTRAINT "library_jobs_owner_instance_id_check" CHECK (
        char_length("owner_instance_id") BETWEEN 1 AND 128
    ),
    CONSTRAINT "library_jobs_shots_check" CHECK (jsonb_typeof("shots") = 'array')
);

-- CreateIndex
CREATE UNIQUE INDEX "library_items_project_path_key"
ON "business"."library_items"("workspace_id", "owner_namespace", "workbench", "project_id", "relative_path");

-- CreateIndex
CREATE INDEX "library_items_project_idx"
ON "business"."library_items"("workspace_id", "owner_namespace", "workbench", "project_id");

-- CreateIndex
CREATE INDEX "library_items_book_idx"
ON "business"."library_items"("owner_namespace", "workbench", "project_id", "book_id");

-- CreateIndex
CREATE INDEX "library_jobs_book_status_idx"
ON "business"."library_jobs"("workspace_id", "owner_namespace", "workbench", "project_id", "book_id", "status");

-- CreateIndex
CREATE INDEX "library_jobs_lease_idx"
ON "business"."library_jobs"("lease_expires_at");

-- Runtime role receives DML only on the tables owned by the library module.
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."library_items" TO "library_app";
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."library_jobs" TO "library_app";
