-- CreateTable
CREATE TABLE "business"."project_script_documents" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "file_name" TEXT NOT NULL,
    "stem" TEXT NOT NULL,
    "format" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "sha256" TEXT NOT NULL,
    "byte_size" BIGINT NOT NULL,
    "created_by_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "project_script_documents_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "project_script_documents_workbench_check" CHECK ("workbench" = 'cy'),
    CONSTRAINT "project_script_documents_format_check" CHECK ("format" IN ('txt', 'md')),
    CONSTRAINT "project_script_documents_file_name_check" CHECK (char_length("file_name") BETWEEN 1 AND 255),
    CONSTRAINT "project_script_documents_stem_check" CHECK (char_length("stem") BETWEEN 1 AND 255),
    CONSTRAINT "project_script_documents_sha256_check" CHECK (char_length("sha256") = 64),
    CONSTRAINT "project_script_documents_byte_size_check" CHECK ("byte_size" >= 0),
    CONSTRAINT "project_script_documents_content_check" CHECK (char_length("content") <= 20000),
    CONSTRAINT "project_script_documents_creator_check" CHECK (char_length("created_by_user_id") BETWEEN 1 AND 128)
);

-- CreateTable
CREATE TABLE "business"."project_script_videos" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "asset_id" TEXT NOT NULL,
    "version_id" TEXT NOT NULL,
    "file_name" TEXT NOT NULL,
    "stem" TEXT NOT NULL,
    "sha256" TEXT NOT NULL,
    "byte_size" BIGINT NOT NULL,
    "content_type" TEXT NOT NULL,
    "choice" TEXT NOT NULL DEFAULT 'auto',
    "script_id" TEXT,
    "manuscript_text" TEXT,
    "created_by_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "project_script_videos_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "project_script_videos_workbench_check" CHECK ("workbench" = 'cy'),
    CONSTRAINT "project_script_videos_choice_check" CHECK ("choice" IN ('auto', 'none', 'script')),
    CONSTRAINT "project_script_videos_choice_script_check" CHECK (("choice" = 'script' AND "script_id" IS NOT NULL) OR ("choice" <> 'script' AND "script_id" IS NULL)),
    CONSTRAINT "project_script_videos_file_name_check" CHECK (char_length("file_name") BETWEEN 1 AND 255),
    CONSTRAINT "project_script_videos_stem_check" CHECK (char_length("stem") BETWEEN 1 AND 255),
    CONSTRAINT "project_script_videos_sha256_check" CHECK (char_length("sha256") = 64),
    CONSTRAINT "project_script_videos_byte_size_check" CHECK ("byte_size" > 0),
    CONSTRAINT "project_script_videos_content_type_check" CHECK (char_length("content_type") BETWEEN 1 AND 255),
    CONSTRAINT "project_script_videos_asset_check" CHECK (char_length("asset_id") BETWEEN 1 AND 128 AND char_length("version_id") BETWEEN 1 AND 128),
    CONSTRAINT "project_script_videos_manuscript_check" CHECK ("manuscript_text" IS NULL OR char_length("manuscript_text") <= 20000),
    CONSTRAINT "project_script_videos_creator_check" CHECK (char_length("created_by_user_id") BETWEEN 1 AND 128),
    CONSTRAINT "project_script_videos_script_id_fkey" FOREIGN KEY ("script_id") REFERENCES "business"."project_script_documents"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "business"."project_script_drafts" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "video_id" TEXT NOT NULL,
    "transcription_id" TEXT,
    "status" TEXT NOT NULL DEFAULT 'generating',
    "model_json" JSONB NOT NULL,
    "original_json" JSONB,
    "corrected_json" JSONB,
    "revision" INTEGER NOT NULL DEFAULT 0,
    "error_json" JSONB,
    "created_by_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "project_script_drafts_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "project_script_drafts_workbench_check" CHECK ("workbench" = 'cy'),
    CONSTRAINT "project_script_drafts_status_check" CHECK ("status" IN ('generating', 'ready', 'failed')),
    CONSTRAINT "project_script_drafts_revision_check" CHECK ("revision" >= 0),
    CONSTRAINT "project_script_drafts_transcription_check" CHECK ("transcription_id" IS NULL OR char_length("transcription_id") BETWEEN 1 AND 128),
    CONSTRAINT "project_script_drafts_creator_check" CHECK (char_length("created_by_user_id") BETWEEN 1 AND 128),
    CONSTRAINT "project_script_drafts_video_id_fkey" FOREIGN KEY ("video_id") REFERENCES "business"."project_script_videos"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "project_script_documents_file_name_key"
ON "business"."project_script_documents"("workspace_id", "owner_namespace", "workbench", "project_id", "file_name");

-- CreateIndex
CREATE INDEX "project_script_documents_scope_created_idx"
ON "business"."project_script_documents"("workspace_id", "owner_namespace", "workbench", "project_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "project_script_videos_file_name_key"
ON "business"."project_script_videos"("workspace_id", "owner_namespace", "workbench", "project_id", "file_name");

-- CreateIndex
CREATE INDEX "project_script_videos_scope_created_idx"
ON "business"."project_script_videos"("workspace_id", "owner_namespace", "workbench", "project_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "project_script_drafts_video_key"
ON "business"."project_script_drafts"("workspace_id", "owner_namespace", "workbench", "project_id", "video_id");

-- CreateIndex
CREATE INDEX "project_script_drafts_scope_created_idx"
ON "business"."project_script_drafts"("workspace_id", "owner_namespace", "workbench", "project_id", "created_at");

-- Runtime role receives DML only on the tables owned by the project module.
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."project_script_documents" TO "project_app";
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."project_script_videos" TO "project_app";
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."project_script_drafts" TO "project_app";
