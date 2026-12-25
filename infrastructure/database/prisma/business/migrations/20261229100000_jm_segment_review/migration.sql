-- CreateTable
CREATE TABLE "business"."jm_segment_uploads" (
    "id" TEXT NOT NULL,
    "task_id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "segment_index" INTEGER NOT NULL,
    "file_name" TEXT NOT NULL,
    "content_type" TEXT NOT NULL,
    "byte_size" BIGINT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "version_id" TEXT,
    "created_by_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "jm_segment_uploads_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "jm_segment_uploads_workbench_check" CHECK ("workbench" = 'jm'),
    CONSTRAINT "jm_segment_uploads_segment_index_check" CHECK ("segment_index" >= 0),
    CONSTRAINT "jm_segment_uploads_file_name_check" CHECK (char_length("file_name") BETWEEN 1 AND 255),
    CONSTRAINT "jm_segment_uploads_byte_size_check" CHECK ("byte_size" > 0 AND "byte_size" <= 2147483648),
    CONSTRAINT "jm_segment_uploads_status_check" CHECK ("status" IN ('pending', 'registered')),
    CONSTRAINT "jm_segment_uploads_registration_check" CHECK (
        ("status" = 'pending' AND "version_id" IS NULL)
        OR ("status" = 'registered' AND "version_id" IS NOT NULL)
    )
);

-- CreateIndex
CREATE INDEX "jm_segment_uploads_task_segment_status_idx"
ON "business"."jm_segment_uploads"("task_id", "segment_index", "status", "updated_at");

-- CreateIndex
CREATE INDEX "jm_segment_uploads_scope_project_idx"
ON "business"."jm_segment_uploads"("workspace_id", "owner_namespace", "workbench", "project_id");

-- CreateTable
CREATE TABLE "business"."jm_segment_versions" (
    "id" TEXT NOT NULL,
    "task_id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "segment_index" INTEGER NOT NULL,
    "version_number" INTEGER NOT NULL,
    "file_name" TEXT NOT NULL,
    "content_type" TEXT NOT NULL,
    "byte_size" BIGINT NOT NULL,
    "sha256" TEXT NOT NULL,
    "platform_version_id" TEXT NOT NULL,
    "holder_id" TEXT NOT NULL,
    "upload_id" TEXT NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "jm_segment_versions_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "jm_segment_versions_workbench_check" CHECK ("workbench" = 'jm'),
    CONSTRAINT "jm_segment_versions_segment_index_check" CHECK ("segment_index" >= 0),
    CONSTRAINT "jm_segment_versions_version_number_check" CHECK ("version_number" >= 1),
    CONSTRAINT "jm_segment_versions_file_name_check" CHECK (char_length("file_name") BETWEEN 1 AND 255),
    CONSTRAINT "jm_segment_versions_byte_size_check" CHECK ("byte_size" > 0 AND "byte_size" <= 2147483648),
    CONSTRAINT "jm_segment_versions_sha256_check" CHECK ("sha256" ~ '^[0-9a-f]{64}$'),
    CONSTRAINT "jm_segment_versions_upload_unique" UNIQUE ("upload_id"),
    CONSTRAINT "jm_segment_versions_segment_version_unique" UNIQUE ("task_id", "segment_index", "version_number")
);

-- CreateIndex
CREATE UNIQUE INDEX "jm_segment_versions_one_active_idx"
ON "business"."jm_segment_versions"("task_id", "segment_index") WHERE "is_active";

-- CreateIndex
CREATE INDEX "jm_segment_versions_task_segment_created_idx"
ON "business"."jm_segment_versions"("task_id", "segment_index", "created_at");

-- CreateIndex
CREATE INDEX "jm_segment_versions_scope_project_idx"
ON "business"."jm_segment_versions"("workspace_id", "owner_namespace", "workbench", "project_id");

-- CreateTable
CREATE TABLE "business"."jm_segment_reviews" (
    "id" TEXT NOT NULL,
    "task_id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "segment_index" INTEGER NOT NULL,
    "version_id" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'reviewing',
    "review_trigger" TEXT NOT NULL DEFAULT 'manual',
    "profile_key" TEXT NOT NULL,
    "model_parameters" JSONB NOT NULL,
    "analysis_profile_key" TEXT NOT NULL,
    "analysis_parameters" JSONB NOT NULL,
    "platform_transcription_id" TEXT,
    "platform_analysis_id" TEXT,
    "check_json" JSONB,
    "created_by_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "completed_at" TIMESTAMP(3),
    CONSTRAINT "jm_segment_reviews_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "jm_segment_reviews_workbench_check" CHECK ("workbench" = 'jm'),
    CONSTRAINT "jm_segment_reviews_segment_index_check" CHECK ("segment_index" >= 0),
    CONSTRAINT "jm_segment_reviews_status_check" CHECK ("status" IN ('reviewing', 'passed', 'review')),
    CONSTRAINT "jm_segment_reviews_trigger_check" CHECK ("review_trigger" IN ('manual', 'initial')),
    CONSTRAINT "jm_segment_reviews_model_parameters_check" CHECK (jsonb_typeof("model_parameters") = 'object'),
    CONSTRAINT "jm_segment_reviews_analysis_parameters_check" CHECK (jsonb_typeof("analysis_parameters") = 'object'),
    CONSTRAINT "jm_segment_reviews_check_json_check" CHECK (
        "check_json" IS NULL OR jsonb_typeof("check_json") = 'object'
    )
);

-- CreateIndex
CREATE INDEX "jm_segment_reviews_version_created_idx"
ON "business"."jm_segment_reviews"("version_id", "created_at");

-- CreateIndex
CREATE INDEX "jm_segment_reviews_task_segment_idx"
ON "business"."jm_segment_reviews"("task_id", "segment_index", "created_at");

-- CreateIndex
CREATE INDEX "jm_segment_reviews_scope_project_idx"
ON "business"."jm_segment_reviews"("workspace_id", "owner_namespace", "workbench", "project_id");

-- CreateTable
CREATE TABLE "business"."jm_segment_confirmations" (
    "id" TEXT NOT NULL,
    "task_id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "segment_index" INTEGER NOT NULL,
    "version_id" TEXT NOT NULL,
    "confirmed_by_user_id" TEXT NOT NULL,
    "confirmed_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "jm_segment_confirmations_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "jm_segment_confirmations_workbench_check" CHECK ("workbench" = 'jm'),
    CONSTRAINT "jm_segment_confirmations_segment_index_check" CHECK ("segment_index" >= 0),
    CONSTRAINT "jm_segment_confirmations_version_unique" UNIQUE ("version_id")
);

-- CreateIndex
CREATE INDEX "jm_segment_confirmations_task_segment_idx"
ON "business"."jm_segment_confirmations"("task_id", "segment_index", "confirmed_at");

-- CreateIndex
CREATE INDEX "jm_segment_confirmations_scope_project_idx"
ON "business"."jm_segment_confirmations"("workspace_id", "owner_namespace", "workbench", "project_id");

-- Runtime role receives DML only on JM segment review tables.
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."jm_segment_uploads" TO "jm_app";
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."jm_segment_versions" TO "jm_app";
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."jm_segment_reviews" TO "jm_app";
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."jm_segment_confirmations" TO "jm_app";
