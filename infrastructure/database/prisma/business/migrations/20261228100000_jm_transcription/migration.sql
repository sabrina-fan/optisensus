-- CreateTable
CREATE TABLE "business"."jm_task_benchmarks" (
    "id" TEXT NOT NULL,
    "task_id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "file_name" TEXT NOT NULL,
    "content_type" TEXT NOT NULL,
    "byte_size" BIGINT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "platform_version_id" TEXT,
    "sha256" TEXT,
    "created_by_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "jm_task_benchmarks_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "jm_task_benchmarks_workbench_check" CHECK ("workbench" = 'jm'),
    CONSTRAINT "jm_task_benchmarks_file_name_check" CHECK (char_length("file_name") BETWEEN 1 AND 255),
    CONSTRAINT "jm_task_benchmarks_byte_size_check" CHECK ("byte_size" > 0 AND "byte_size" <= 2147483648),
    CONSTRAINT "jm_task_benchmarks_status_check" CHECK ("status" IN ('pending', 'registered')),
    CONSTRAINT "jm_task_benchmarks_registration_check" CHECK (
        ("status" = 'pending' AND "platform_version_id" IS NULL AND "sha256" IS NULL)
        OR ("status" = 'registered' AND "platform_version_id" IS NOT NULL
            AND "sha256" IS NOT NULL AND "sha256" ~ '^[0-9a-f]{64}$')
    )
);

-- CreateIndex
CREATE INDEX "jm_task_benchmarks_task_status_updated_idx"
ON "business"."jm_task_benchmarks"("task_id", "status", "updated_at");

-- CreateIndex
CREATE INDEX "jm_task_benchmarks_scope_project_idx"
ON "business"."jm_task_benchmarks"("workspace_id", "owner_namespace", "workbench", "project_id");

-- CreateTable
CREATE TABLE "business"."jm_transcriptions" (
    "id" TEXT NOT NULL,
    "task_id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'queued',
    "profile_key" TEXT,
    "model_parameters" JSONB NOT NULL,
    "transcribe_model" TEXT NOT NULL DEFAULT 'medium',
    "keywords" TEXT NOT NULL DEFAULT '',
    "platform_transcription_id" TEXT,
    "original_text" TEXT,
    "raw_text" TEXT,
    "before_punctuation" TEXT,
    "segments" JSONB NOT NULL,
    "punctuation_changes" JSONB NOT NULL,
    "timeline_summary" JSONB,
    "timeline" JSONB,
    "review_count" INTEGER NOT NULL DEFAULT 0,
    "note" TEXT NOT NULL DEFAULT '',
    "progress" JSONB,
    "error" JSONB,
    "backups" JSONB NOT NULL,
    "created_by_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "completed_at" TIMESTAMP(3),
    CONSTRAINT "jm_transcriptions_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "jm_transcriptions_task_id_key" UNIQUE ("task_id"),
    CONSTRAINT "jm_transcriptions_workbench_check" CHECK ("workbench" = 'jm'),
    CONSTRAINT "jm_transcriptions_status_check" CHECK (
        "status" IN ('queued', 'normalizing', 'transcribing', 'saving', 'succeeded', 'failed', 'cancelled')
    ),
    CONSTRAINT "jm_transcriptions_transcribe_model_check" CHECK ("transcribe_model" IN ('small', 'medium')),
    CONSTRAINT "jm_transcriptions_keywords_length_check" CHECK (char_length("keywords") <= 600),
    CONSTRAINT "jm_transcriptions_profile_key_check" CHECK (
        "profile_key" IS NULL OR "profile_key" ~ '^[A-Za-z0-9._:-]{1,128}$'
    ),
    CONSTRAINT "jm_transcriptions_model_parameters_check" CHECK (jsonb_typeof("model_parameters") = 'object'),
    CONSTRAINT "jm_transcriptions_segments_check" CHECK (jsonb_typeof("segments") = 'array'),
    CONSTRAINT "jm_transcriptions_punctuation_changes_check" CHECK (jsonb_typeof("punctuation_changes") = 'array'),
    CONSTRAINT "jm_transcriptions_backups_check" CHECK (jsonb_typeof("backups") = 'array'),
    CONSTRAINT "jm_transcriptions_review_count_check" CHECK ("review_count" >= 0)
);

-- CreateIndex
CREATE INDEX "jm_transcriptions_scope_project_idx"
ON "business"."jm_transcriptions"("workspace_id", "owner_namespace", "workbench", "project_id");

-- Runtime role receives DML only on JM transcription tables.
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."jm_task_benchmarks" TO "jm_app";
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."jm_transcriptions" TO "jm_app";
