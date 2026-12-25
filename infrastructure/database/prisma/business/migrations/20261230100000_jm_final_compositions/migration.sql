-- CreateTable
CREATE TABLE "business"."jm_final_compositions" (
    "id" TEXT NOT NULL,
    "task_id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "version_number" INTEGER NOT NULL,
    "source_segments" JSONB NOT NULL,
    "file_name" TEXT NOT NULL,
    "content_type" TEXT NOT NULL,
    "byte_size" BIGINT NOT NULL,
    "sha256" TEXT NOT NULL,
    "duration_seconds" DOUBLE PRECISION NOT NULL,
    "width" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "fps" INTEGER NOT NULL,
    "frame_count" INTEGER NOT NULL,
    "video_codec" TEXT NOT NULL,
    "pixel_format" TEXT NOT NULL,
    "audio_codec" TEXT NOT NULL,
    "audio_channels" INTEGER NOT NULL,
    "audio_sample_rate" INTEGER NOT NULL,
    "platform_version_id" TEXT NOT NULL,
    "holder_id" TEXT NOT NULL,
    "asset_id" TEXT NOT NULL,
    "asset_link_id" TEXT NOT NULL,
    "asset_name" TEXT NOT NULL,
    "archive_id" TEXT NOT NULL,
    "archive_item_id" TEXT NOT NULL,
    "archive_key" TEXT NOT NULL,
    "archive_date" TEXT NOT NULL,
    "archive_manifest_sha256" TEXT NOT NULL,
    "license_provider" TEXT NOT NULL,
    "license_authorized" BOOLEAN NOT NULL,
    "watermark_erase" BOOLEAN NOT NULL DEFAULT false,
    "created_by_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "jm_final_compositions_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "jm_final_compositions_workbench_check" CHECK ("workbench" = 'jm'),
    CONSTRAINT "jm_final_compositions_version_number_check" CHECK ("version_number" >= 1),
    CONSTRAINT "jm_final_compositions_source_segments_check" CHECK (jsonb_typeof("source_segments") = 'array' AND jsonb_array_length("source_segments") >= 1),
    CONSTRAINT "jm_final_compositions_file_name_check" CHECK (char_length("file_name") BETWEEN 1 AND 255),
    CONSTRAINT "jm_final_compositions_content_type_check" CHECK ("content_type" = 'video/mp4'),
    CONSTRAINT "jm_final_compositions_byte_size_check" CHECK ("byte_size" > 0 AND "byte_size" <= 2147483648),
    CONSTRAINT "jm_final_compositions_sha256_check" CHECK ("sha256" ~ '^[0-9a-f]{64}$'),
    CONSTRAINT "jm_final_compositions_duration_check" CHECK ("duration_seconds" > 0 AND "duration_seconds" <= 86400),
    CONSTRAINT "jm_final_compositions_dimensions_check" CHECK ("width" > 0 AND "height" > 0 AND "fps" > 0 AND "frame_count" > 0),
    CONSTRAINT "jm_final_compositions_audio_check" CHECK ("audio_channels" > 0 AND "audio_sample_rate" > 0),
    CONSTRAINT "jm_final_compositions_format_check" CHECK ("width" = 720 AND "height" = 1280 AND "fps" = 24 AND "video_codec" = 'h264' AND "pixel_format" = 'yuv420p' AND "audio_codec" = 'aac' AND "audio_channels" = 1 AND "audio_sample_rate" = 44100),
    CONSTRAINT "jm_final_compositions_archive_date_check" CHECK ("archive_date" ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
    CONSTRAINT "jm_final_compositions_archive_manifest_sha256_check" CHECK ("archive_manifest_sha256" ~ '^[0-9a-f]{64}$'),
    CONSTRAINT "jm_final_compositions_license_check" CHECK ("license_provider" = 'jimeng' AND "license_authorized" = true),
    CONSTRAINT "jm_final_compositions_no_watermark_erase_check" CHECK ("watermark_erase" = false),
    CONSTRAINT "jm_final_compositions_platform_version_unique" UNIQUE ("platform_version_id"),
    CONSTRAINT "jm_final_compositions_task_version_unique" UNIQUE ("task_id", "version_number")
);

-- CreateIndex
CREATE INDEX "jm_final_compositions_task_created_idx"
ON "business"."jm_final_compositions"("task_id", "created_at");

-- CreateIndex
CREATE INDEX "jm_final_compositions_scope_project_idx"
ON "business"."jm_final_compositions"("workspace_id", "owner_namespace", "workbench", "project_id");

-- Runtime role receives DML only on JM final composition table.
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."jm_final_compositions" TO "jm_app";
