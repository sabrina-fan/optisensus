-- CreateTable
CREATE TABLE "business"."jm_task_references" (
    "id" TEXT NOT NULL,
    "task_id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "status" TEXT NOT NULL,
    "source" JSONB NOT NULL,
    "processed" JSONB NOT NULL,
    "history" JSONB NOT NULL,
    "created_by_user_id" TEXT NOT NULL,
    "updated_by_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "jm_task_references_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "jm_task_references_workbench_check" CHECK ("workbench" = 'jm'),
    CONSTRAINT "jm_task_references_role_check" CHECK ("role" IN ('person', 'product', 'wardrobe')),
    CONSTRAINT "jm_task_references_status_check" CHECK ("status" IN ('active', 'removed')),
    CONSTRAINT "jm_task_references_revision_check" CHECK ("revision" >= 1),
    CONSTRAINT "jm_task_references_source_check" CHECK (jsonb_typeof("source") = 'object'),
    CONSTRAINT "jm_task_references_processed_check" CHECK (jsonb_typeof("processed") = 'object'),
    CONSTRAINT "jm_task_references_history_check" CHECK (jsonb_typeof("history") = 'array'),
    CONSTRAINT "jm_task_references_task_role_unique" UNIQUE ("task_id", "role")
);

-- CreateTable
CREATE TABLE "business"."jm_reference_uploads" (
    "id" TEXT NOT NULL,
    "task_id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "file_name" TEXT NOT NULL,
    "content_type" TEXT NOT NULL,
    "byte_size" BIGINT NOT NULL,
    "status" TEXT NOT NULL,
    "platform_version_id" TEXT,
    "sha256" TEXT,
    "created_by_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "jm_reference_uploads_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "jm_reference_uploads_workbench_check" CHECK ("workbench" = 'jm'),
    CONSTRAINT "jm_reference_uploads_role_check" CHECK ("role" IN ('person', 'product', 'wardrobe')),
    CONSTRAINT "jm_reference_uploads_status_check" CHECK ("status" IN ('pending', 'registered')),
    CONSTRAINT "jm_reference_uploads_file_name_check" CHECK (char_length("file_name") BETWEEN 1 AND 255),
    CONSTRAINT "jm_reference_uploads_byte_size_check" CHECK ("byte_size" > 0 AND "byte_size" <= 2147483648),
    CONSTRAINT "jm_reference_uploads_sha256_check" CHECK ("sha256" IS NULL OR "sha256" ~ '^[0-9a-f]{64}$'),
    CONSTRAINT "jm_reference_uploads_version_check" CHECK ("platform_version_id" IS NULL OR char_length("platform_version_id") > 0),
    CONSTRAINT "jm_reference_uploads_registered_check" CHECK ("status" = 'pending' OR ("platform_version_id" IS NOT NULL AND "sha256" IS NOT NULL))
);

-- CreateTable
CREATE TABLE "business"."jm_wardrobe_extractions" (
    "id" TEXT NOT NULL,
    "cache_key" TEXT NOT NULL,
    "task_id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "source_version_id" TEXT NOT NULL,
    "source_sha256" TEXT NOT NULL,
    "crop_version" TEXT NOT NULL,
    "crop_region" JSONB NOT NULL,
    "platform_version_id" TEXT NOT NULL,
    "holder_id" TEXT NOT NULL,
    "image_sha256" TEXT NOT NULL,
    "byte_size" BIGINT NOT NULL,
    "width" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "quality" JSONB NOT NULL,
    "execution_id" TEXT NOT NULL,
    "extracted_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "jm_wardrobe_extractions_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "jm_wardrobe_extractions_workbench_check" CHECK ("workbench" = 'jm'),
    CONSTRAINT "jm_wardrobe_extractions_source_sha256_check" CHECK ("source_sha256" ~ '^[0-9a-f]{64}$'),
    CONSTRAINT "jm_wardrobe_extractions_image_sha256_check" CHECK ("image_sha256" ~ '^[0-9a-f]{64}$'),
    CONSTRAINT "jm_wardrobe_extractions_byte_size_check" CHECK ("byte_size" > 0 AND "byte_size" <= 2147483648),
    CONSTRAINT "jm_wardrobe_extractions_dimensions_check" CHECK ("width" > 0 AND "height" > 0),
    CONSTRAINT "jm_wardrobe_extractions_crop_region_check" CHECK (jsonb_typeof("crop_region") = 'object'),
    CONSTRAINT "jm_wardrobe_extractions_quality_check" CHECK (jsonb_typeof("quality") = 'object'),
    CONSTRAINT "jm_wardrobe_extractions_cache_key_unique" UNIQUE ("cache_key")
);

-- CreateTable
CREATE TABLE "business"."jm_appearance_copies" (
    "id" TEXT NOT NULL,
    "source_task_id" TEXT NOT NULL,
    "target_task_id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "created_by_user_id" TEXT NOT NULL,
    "source_references" JSONB NOT NULL,
    "target_references" JSONB NOT NULL,
    "prompt_history" JSONB NOT NULL,
    "budget" JSONB NOT NULL,
    "segment_map" JSONB NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "jm_appearance_copies_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "jm_appearance_copies_workbench_check" CHECK ("workbench" = 'jm'),
    CONSTRAINT "jm_appearance_copies_source_references_check" CHECK (jsonb_typeof("source_references") = 'array'),
    CONSTRAINT "jm_appearance_copies_target_references_check" CHECK (jsonb_typeof("target_references") = 'array'),
    CONSTRAINT "jm_appearance_copies_prompt_history_check" CHECK (jsonb_typeof("prompt_history") = 'array'),
    CONSTRAINT "jm_appearance_copies_budget_check" CHECK (jsonb_typeof("budget") = 'object'),
    CONSTRAINT "jm_appearance_copies_segment_map_check" CHECK (jsonb_typeof("segment_map") = 'array'),
    CONSTRAINT "jm_appearance_copies_target_unique" UNIQUE ("target_task_id")
);

-- CreateIndex
CREATE INDEX "jm_task_references_scope_idx"
ON "business"."jm_task_references"("workspace_id", "owner_namespace", "workbench", "project_id");

-- CreateIndex
CREATE INDEX "jm_reference_uploads_task_role_idx"
ON "business"."jm_reference_uploads"("task_id", "role");

-- CreateIndex
CREATE INDEX "jm_reference_uploads_scope_idx"
ON "business"."jm_reference_uploads"("workspace_id", "owner_namespace", "workbench", "project_id");

-- CreateIndex
CREATE INDEX "jm_wardrobe_extractions_lookup_idx"
ON "business"."jm_wardrobe_extractions"("workspace_id", "owner_namespace", "workbench", "project_id", "user_id", "source_sha256", "crop_version");

-- CreateIndex
CREATE INDEX "jm_appearance_copies_source_idx"
ON "business"."jm_appearance_copies"("source_task_id", "created_at");

-- CreateIndex
CREATE INDEX "jm_appearance_copies_scope_idx"
ON "business"."jm_appearance_copies"("workspace_id", "owner_namespace", "workbench", "project_id");

-- Runtime role receives DML only on JM reference tables.
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."jm_task_references" TO "jm_app";
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."jm_reference_uploads" TO "jm_app";
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."jm_wardrobe_extractions" TO "jm_app";
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."jm_appearance_copies" TO "jm_app";
