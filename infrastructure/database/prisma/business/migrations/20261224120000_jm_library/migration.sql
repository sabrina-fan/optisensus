-- CreateTable
CREATE TABLE "business"."jm_libraries" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "authorization" JSONB NOT NULL,
    "asset_revision" INTEGER NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'active',
    "created_by_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),
    "deleted_by_user_id" TEXT,
    CONSTRAINT "jm_libraries_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "jm_libraries_workbench_check" CHECK ("workbench" = 'jm'),
    CONSTRAINT "jm_libraries_name_check" CHECK (char_length("name") BETWEEN 1 AND 80),
    CONSTRAINT "jm_libraries_purpose_check" CHECK ("purpose" IN ('narration', 'tour')),
    CONSTRAINT "jm_libraries_authorization_check" CHECK (jsonb_typeof("authorization") = 'object'),
    CONSTRAINT "jm_libraries_asset_revision_check" CHECK ("asset_revision" >= 0),
    CONSTRAINT "jm_libraries_status_check" CHECK ("status" IN ('active', 'deleted')),
    CONSTRAINT "jm_libraries_deleted_state_check" CHECK (
        ("status" = 'active' AND "deleted_at" IS NULL AND "deleted_by_user_id" IS NULL)
        OR ("status" = 'deleted' AND "deleted_at" IS NOT NULL AND "deleted_by_user_id" IS NOT NULL)
    )
);

-- CreateIndex
CREATE INDEX "jm_libraries_workspace_id_owner_namespace_workbench_status_idx"
ON "business"."jm_libraries"("workspace_id", "owner_namespace", "workbench", "status");

-- CreateIndex
CREATE INDEX "jm_libraries_workspace_id_owner_namespace_workbench_deleted_at_idx"
ON "business"."jm_libraries"("workspace_id", "owner_namespace", "workbench", "deleted_at");

-- CreateTable
CREATE TABLE "business"."jm_library_assets" (
    "id" TEXT NOT NULL,
    "library_id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "file_name" TEXT NOT NULL,
    "content_type" TEXT NOT NULL,
    "byte_size" BIGINT NOT NULL,
    "sha256" TEXT NOT NULL,
    "platform_version_id" TEXT NOT NULL,
    "platform_upload_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "jm_library_assets_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "jm_library_assets_workbench_check" CHECK ("workbench" = 'jm'),
    CONSTRAINT "jm_library_assets_role_check" CHECK ("role" IN ('person', 'voice')),
    CONSTRAINT "jm_library_assets_file_name_check" CHECK (
        ("role" = 'person' AND "file_name" ~ '^人物参考\.(mp4|mov|webm|mkv)$')
        OR ("role" = 'voice' AND "file_name" ~ '^音色参考\.(mp4|mov|webm|mkv|mp3|wav|m4a|aac|ogg|flac)$')
    ),
    CONSTRAINT "jm_library_assets_byte_size_check" CHECK ("byte_size" > 0 AND "byte_size" <= 2147483648),
    CONSTRAINT "jm_library_assets_sha256_check" CHECK ("sha256" ~ '^[0-9a-f]{64}$')
);

-- CreateIndex
CREATE UNIQUE INDEX "jm_library_assets_library_id_role_key"
ON "business"."jm_library_assets"("library_id", "role");

-- CreateIndex
CREATE INDEX "jm_library_assets_workspace_id_owner_namespace_workbench_idx"
ON "business"."jm_library_assets"("workspace_id", "owner_namespace", "workbench");

-- CreateTable
CREATE TABLE "business"."jm_library_uploads" (
    "id" TEXT NOT NULL,
    "library_id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "file_name" TEXT NOT NULL,
    "content_type" TEXT NOT NULL,
    "byte_size" BIGINT NOT NULL,
    "sha256" TEXT,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "platform_version_id" TEXT,
    "created_by_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "jm_library_uploads_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "jm_library_uploads_workbench_check" CHECK ("workbench" = 'jm'),
    CONSTRAINT "jm_library_uploads_role_check" CHECK ("role" IN ('person', 'voice')),
    CONSTRAINT "jm_library_uploads_file_name_check" CHECK (
        ("role" = 'person' AND "file_name" ~ '^人物参考\.(mp4|mov|webm|mkv)$')
        OR ("role" = 'voice' AND "file_name" ~ '^音色参考\.(mp4|mov|webm|mkv|mp3|wav|m4a|aac|ogg|flac)$')
    ),
    CONSTRAINT "jm_library_uploads_byte_size_check" CHECK ("byte_size" > 0 AND "byte_size" <= 2147483648),
    CONSTRAINT "jm_library_uploads_status_check" CHECK ("status" IN ('pending', 'registered')),
    CONSTRAINT "jm_library_uploads_registration_check" CHECK (
        ("status" = 'pending' AND "platform_version_id" IS NULL AND "sha256" IS NULL)
        OR ("status" = 'registered' AND "platform_version_id" IS NOT NULL
            AND "sha256" IS NOT NULL AND "sha256" ~ '^[0-9a-f]{64}$')
    )
);

-- CreateIndex
CREATE INDEX "jm_library_uploads_library_id_role_status_idx"
ON "business"."jm_library_uploads"("library_id", "role", "status");

-- CreateIndex
CREATE INDEX "jm_library_uploads_workspace_id_owner_namespace_workbench_idx"
ON "business"."jm_library_uploads"("workspace_id", "owner_namespace", "workbench");

-- CreateTable
CREATE TABLE "business"."jm_library_settings" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "default_library_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "jm_library_settings_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "jm_library_settings_workbench_check" CHECK ("workbench" = 'jm')
);

-- CreateIndex
CREATE UNIQUE INDEX "jm_library_settings_workspace_id_owner_namespace_workbench_key"
ON "business"."jm_library_settings"("workspace_id", "owner_namespace", "workbench");

-- CreateTable
CREATE TABLE "business"."jm_tasks" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "script" TEXT NOT NULL,
    "speed" DOUBLE PRECISION NOT NULL,
    "budget" DOUBLE PRECISION NOT NULL,
    "spent" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "segments" JSONB NOT NULL,
    "library_id" TEXT,
    "library_name" TEXT,
    "material_revision" TEXT,
    "created_by_user_id" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "jm_tasks_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "jm_tasks_workbench_check" CHECK ("workbench" = 'jm'),
    CONSTRAINT "jm_tasks_name_check" CHECK (char_length("name") BETWEEN 1 AND 80),
    CONSTRAINT "jm_tasks_kind_check" CHECK ("kind" IN ('narration', 'tour')),
    CONSTRAINT "jm_tasks_speed_check" CHECK ("speed" > 0),
    CONSTRAINT "jm_tasks_budget_check" CHECK ("budget" >= 0),
    CONSTRAINT "jm_tasks_spent_check" CHECK ("spent" >= 0),
    CONSTRAINT "jm_tasks_segments_check" CHECK (jsonb_typeof("segments") = 'array'),
    CONSTRAINT "jm_tasks_material_revision_check" CHECK (
        "material_revision" IS NULL OR "material_revision" ~ '^[0-9a-f]{16}$'
    ),
    CONSTRAINT "jm_tasks_library_state_check" CHECK (
        ("library_id" IS NULL AND "library_name" IS NULL AND "material_revision" IS NULL)
        OR ("library_id" IS NOT NULL AND "library_name" IS NOT NULL AND "material_revision" IS NOT NULL)
    ),
    CONSTRAINT "jm_tasks_version_check" CHECK ("version" >= 1)
);

-- CreateIndex
CREATE INDEX "jm_tasks_workspace_id_owner_namespace_workbench_project_id_idx"
ON "business"."jm_tasks"("workspace_id", "owner_namespace", "workbench", "project_id");

-- CreateTable
CREATE TABLE "business"."jm_task_media" (
    "id" TEXT NOT NULL,
    "task_id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "source_library_id" TEXT NOT NULL,
    "source_library_name" TEXT NOT NULL,
    "source_library_revision" INTEGER NOT NULL,
    "platform_version_id" TEXT NOT NULL,
    "holder_id" TEXT NOT NULL,
    "file_name" TEXT NOT NULL,
    "content_type" TEXT NOT NULL,
    "byte_size" BIGINT NOT NULL,
    "sha256" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "jm_task_media_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "jm_task_media_workbench_check" CHECK ("workbench" = 'jm'),
    CONSTRAINT "jm_task_media_role_check" CHECK ("role" IN ('person', 'voice')),
    CONSTRAINT "jm_task_media_file_name_check" CHECK (
        ("role" = 'person' AND "file_name" ~ '^人物参考\.(mp4|mov|webm|mkv)$')
        OR ("role" = 'voice' AND "file_name" ~ '^音色参考\.(mp4|mov|webm|mkv|mp3|wav|m4a|aac|ogg|flac)$')
    ),
    CONSTRAINT "jm_task_media_source_revision_check" CHECK ("source_library_revision" >= 0),
    CONSTRAINT "jm_task_media_byte_size_check" CHECK ("byte_size" > 0 AND "byte_size" <= 2147483648),
    CONSTRAINT "jm_task_media_sha256_check" CHECK ("sha256" ~ '^[0-9a-f]{64}$'),
    CONSTRAINT "jm_task_media_holder_check" CHECK (char_length("holder_id") BETWEEN 1 AND 128)
);

-- CreateIndex
CREATE UNIQUE INDEX "jm_task_media_task_id_role_key"
ON "business"."jm_task_media"("task_id", "role");

-- CreateIndex
CREATE INDEX "jm_task_media_workspace_id_owner_namespace_workbench_project_idx"
ON "business"."jm_task_media"("workspace_id", "owner_namespace", "workbench", "project_id");

-- CreateTable
CREATE TABLE "business"."jm_hold_outbox" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "platform_version_id" TEXT NOT NULL,
    "holder_id" TEXT NOT NULL,
    "operation" TEXT NOT NULL DEFAULT 'release',
    "status" TEXT NOT NULL DEFAULT 'pending',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "completed_at" TIMESTAMP(3),
    CONSTRAINT "jm_hold_outbox_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "jm_hold_outbox_workbench_check" CHECK ("workbench" = 'jm'),
    CONSTRAINT "jm_hold_outbox_operation_check" CHECK ("operation" = 'release'),
    CONSTRAINT "jm_hold_outbox_status_check" CHECK ("status" IN ('pending', 'done')),
    CONSTRAINT "jm_hold_outbox_attempts_check" CHECK ("attempts" >= 0),
    CONSTRAINT "jm_hold_outbox_completed_state_check" CHECK (
        ("status" = 'pending' AND "completed_at" IS NULL)
        OR ("status" = 'done' AND "completed_at" IS NOT NULL)
    )
);

-- CreateIndex
CREATE INDEX "jm_hold_outbox_workspace_id_owner_namespace_workbench_status_idx"
ON "business"."jm_hold_outbox"("workspace_id", "owner_namespace", "workbench", "status");

-- Runtime role receives DML only on the tables owned by the jm module.
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."jm_libraries" TO "jm_app";
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."jm_library_assets" TO "jm_app";
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."jm_library_uploads" TO "jm_app";
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."jm_library_settings" TO "jm_app";
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."jm_tasks" TO "jm_app";
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."jm_task_media" TO "jm_app";
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."jm_hold_outbox" TO "jm_app";
