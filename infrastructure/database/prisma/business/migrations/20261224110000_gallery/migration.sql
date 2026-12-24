-- CreateTable
CREATE TABLE "business"."gallery_entries" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "entry_key" TEXT NOT NULL,
    "library" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "family" TEXT NOT NULL,
    "note" TEXT NOT NULL,
    "cover_source" TEXT NOT NULL,
    "preview_source" TEXT,
    "license_status" TEXT NOT NULL,
    "license_scope" TEXT NOT NULL,
    "license_id" TEXT,
    "license_expires_at" TIMESTAMP(3),
    "created_by_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "gallery_entries_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "gallery_entries_workbench_check" CHECK ("workbench" IN ('ic', 'cy', 'jm')),
    CONSTRAINT "gallery_entries_entry_key_check" CHECK ("entry_key" ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$'),
    CONSTRAINT "gallery_entries_library_check" CHECK ("library" IN ('local', 'opus', 'hat9', 'showreel', 'studio', 'shotcraft', 'hub', 'catalog')),
    CONSTRAINT "gallery_entries_kind_check" CHECK ("kind" IN ('style', 'effect')),
    CONSTRAINT "gallery_entries_name_check" CHECK (char_length("name") BETWEEN 1 AND 120 AND char_length(btrim("name")) > 0),
    CONSTRAINT "gallery_entries_family_check" CHECK (char_length("family") <= 120),
    CONSTRAINT "gallery_entries_note_check" CHECK (char_length("note") <= 500),
    CONSTRAINT "gallery_entries_cover_source_check" CHECK ("cover_source" IN ('illustration', 'source', 'catalog', 'hub-example')),
    CONSTRAINT "gallery_entries_preview_source_check" CHECK ("preview_source" IS NULL OR "preview_source" IN ('adapted', 'hub-example', 'source', 'native', 'official', 'catalog')),
    CONSTRAINT "gallery_entries_license_status_check" CHECK ("license_status" IN ('authorized', 'unauthorized', 'expired')),
    CONSTRAINT "gallery_entries_license_scope_check" CHECK (char_length("license_scope") BETWEEN 1 AND 120 AND char_length(btrim("license_scope")) > 0),
    CONSTRAINT "gallery_entries_license_id_check" CHECK ("license_id" IS NULL OR char_length("license_id") BETWEEN 1 AND 128),
    CONSTRAINT "gallery_entries_license_state_check" CHECK (
        ("license_status" = 'authorized' AND "license_id" IS NOT NULL)
        OR ("license_status" IN ('unauthorized', 'expired'))
    )
);

-- CreateIndex
CREATE UNIQUE INDEX "gallery_entries_workspace_owner_workbench_entry_key"
ON "business"."gallery_entries"("workspace_id", "owner_namespace", "workbench", "entry_key");

-- CreateIndex
CREATE INDEX "gallery_entries_workspace_owner_workbench_library_kind_idx"
ON "business"."gallery_entries"("workspace_id", "owner_namespace", "workbench", "library", "kind");

-- CreateTable
CREATE TABLE "business"."gallery_history_clips" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ready',
    "license_status" TEXT NOT NULL,
    "license_scope" TEXT NOT NULL,
    "license_id" TEXT,
    "license_expires_at" TIMESTAMP(3),
    "created_by_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "gallery_history_clips_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "gallery_history_clips_workbench_check" CHECK ("workbench" IN ('ic', 'cy', 'jm')),
    CONSTRAINT "gallery_history_clips_title_check" CHECK (char_length("title") BETWEEN 1 AND 120 AND char_length(btrim("title")) > 0),
    CONSTRAINT "gallery_history_clips_version_check" CHECK ("version" >= 1),
    CONSTRAINT "gallery_history_clips_status_check" CHECK ("status" IN ('ready', 'deleted')),
    CONSTRAINT "gallery_history_clips_license_status_check" CHECK ("license_status" IN ('authorized', 'unauthorized', 'expired')),
    CONSTRAINT "gallery_history_clips_license_scope_check" CHECK (char_length("license_scope") BETWEEN 1 AND 120 AND char_length(btrim("license_scope")) > 0),
    CONSTRAINT "gallery_history_clips_license_id_check" CHECK ("license_id" IS NULL OR char_length("license_id") BETWEEN 1 AND 128),
    CONSTRAINT "gallery_history_clips_license_state_check" CHECK (
        ("license_status" = 'authorized' AND "license_id" IS NOT NULL)
        OR ("license_status" IN ('unauthorized', 'expired'))
    )
);

-- CreateIndex
CREATE INDEX "gallery_history_clips_workspace_owner_workbench_project_idx"
ON "business"."gallery_history_clips"("workspace_id", "owner_namespace", "workbench", "project_id", "created_at");

-- CreateTable
CREATE TABLE "business"."gallery_tasks" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "template_id" TEXT NOT NULL,
    "template_version" INTEGER NOT NULL,
    "template_snapshot_hash" TEXT NOT NULL,
    "template_frozen" JSONB NOT NULL,
    "created_by_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "gallery_tasks_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "gallery_tasks_workbench_check" CHECK ("workbench" IN ('ic', 'cy', 'jm')),
    CONSTRAINT "gallery_tasks_title_check" CHECK (char_length("title") BETWEEN 1 AND 120 AND char_length(btrim("title")) > 0),
    CONSTRAINT "gallery_tasks_template_id_check" CHECK (char_length("template_id") BETWEEN 1 AND 128),
    CONSTRAINT "gallery_tasks_template_version_check" CHECK ("template_version" >= 1),
    CONSTRAINT "gallery_tasks_template_hash_check" CHECK ("template_snapshot_hash" ~ '^[0-9a-f]{64}$')
);

-- CreateIndex
CREATE INDEX "gallery_tasks_workspace_owner_workbench_project_idx"
ON "business"."gallery_tasks"("workspace_id", "owner_namespace", "workbench", "project_id", "created_at");

-- CreateTable
CREATE TABLE "business"."gallery_task_items" (
    "id" TEXT NOT NULL,
    "task_id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "item_key" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "binding_kind" TEXT NOT NULL,
    "source_id" TEXT,
    "binding" JSONB NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "gallery_task_items_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "gallery_task_items_workbench_check" CHECK ("workbench" IN ('ic', 'cy', 'jm')),
    CONSTRAINT "gallery_task_items_position_check" CHECK ("position" >= 0),
    CONSTRAINT "gallery_task_items_item_key_check" CHECK ("item_key" ~ '^[A-Za-z0-9._:-]{1,64}$'),
    CONSTRAINT "gallery_task_items_label_check" CHECK (char_length("label") BETWEEN 1 AND 120 AND char_length(btrim("label")) > 0),
    CONSTRAINT "gallery_task_items_binding_kind_check" CHECK ("binding_kind" IN ('gallery-reference', 'gallery-style', 'history-footage', 'none')),
    CONSTRAINT "gallery_task_items_source_id_check" CHECK ("source_id" IS NULL OR char_length("source_id") BETWEEN 1 AND 128),
    CONSTRAINT "gallery_task_items_source_state_check" CHECK (
        ("binding_kind" = 'none' AND "source_id" IS NULL)
        OR ("binding_kind" <> 'none' AND "source_id" IS NOT NULL)
    )
);

-- CreateIndex
CREATE UNIQUE INDEX "gallery_task_items_task_id_item_key_key"
ON "business"."gallery_task_items"("task_id", "item_key");

-- CreateIndex
CREATE UNIQUE INDEX "gallery_task_items_task_id_position_key"
ON "business"."gallery_task_items"("task_id", "position");

-- CreateIndex
CREATE INDEX "gallery_task_items_workspace_owner_workbench_project_idx"
ON "business"."gallery_task_items"("workspace_id", "owner_namespace", "workbench", "project_id", "task_id");

-- Runtime role receives DML only on the tables owned by the gallery module.
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."gallery_entries" TO "gallery_app";
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."gallery_history_clips" TO "gallery_app";
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."gallery_tasks" TO "gallery_app";
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."gallery_task_items" TO "gallery_app";
