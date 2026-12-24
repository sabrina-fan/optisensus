-- CreateTable
CREATE TABLE "business"."prompt_categories" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "source_kind" TEXT NOT NULL DEFAULT 'custom',
    "source_url" TEXT,
    "revision" TEXT NOT NULL DEFAULT '',
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "prompt_categories_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "prompt_categories_workbench_check" CHECK ("workbench" = 'ic'),
    CONSTRAINT "prompt_categories_source_kind_check" CHECK ("source_kind" IN ('custom', 'external')),
    CONSTRAINT "prompt_categories_version_check" CHECK ("version" >= 1),
    CONSTRAINT "prompt_categories_code_check" CHECK (
        char_length("code") BETWEEN 1 AND 64 AND btrim("code") = "code" AND "code" <> '全部' AND lower("code") <> 'all'
    ),
    CONSTRAINT "prompt_categories_name_check" CHECK (
        char_length("name") BETWEEN 1 AND 100 AND char_length(btrim("name")) > 0
    ),
    CONSTRAINT "prompt_categories_description_check" CHECK (char_length("description") <= 1000),
    CONSTRAINT "prompt_categories_revision_check" CHECK (char_length("revision") <= 128),
    CONSTRAINT "prompt_categories_source_url_check" CHECK ("source_url" IS NULL OR char_length("source_url") <= 2048)
);

-- CreateTable
CREATE TABLE "business"."prompt_entries" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "category_code" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "prompt_text" TEXT NOT NULL,
    "tags" JSONB NOT NULL,
    "cover_url" TEXT,
    "source_kind" TEXT NOT NULL DEFAULT 'local',
    "external_key" TEXT,
    "locally_edited" BOOLEAN NOT NULL DEFAULT false,
    "status" TEXT NOT NULL DEFAULT 'active',
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),
    CONSTRAINT "prompt_entries_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "prompt_entries_workbench_check" CHECK ("workbench" = 'ic'),
    CONSTRAINT "prompt_entries_source_kind_check" CHECK ("source_kind" IN ('local', 'external')),
    CONSTRAINT "prompt_entries_status_check" CHECK ("status" IN ('active', 'deleted')),
    CONSTRAINT "prompt_entries_version_check" CHECK ("version" >= 1),
    CONSTRAINT "prompt_entries_category_code_check" CHECK (char_length("category_code") BETWEEN 1 AND 64),
    CONSTRAINT "prompt_entries_title_check" CHECK (
        char_length("title") BETWEEN 1 AND 200 AND char_length(btrim("title")) > 0
    ),
    CONSTRAINT "prompt_entries_prompt_text_check" CHECK (
        char_length("prompt_text") BETWEEN 1 AND 20000 AND char_length(btrim("prompt_text")) > 0
    ),
    CONSTRAINT "prompt_entries_external_key_check" CHECK (
        "external_key" IS NULL OR char_length("external_key") BETWEEN 1 AND 128
    ),
    CONSTRAINT "prompt_entries_cover_url_check" CHECK ("cover_url" IS NULL OR char_length("cover_url") <= 2048),
    CONSTRAINT "prompt_entries_deleted_at_check" CHECK (
        ("status" = 'active' AND "deleted_at" IS NULL)
        OR ("status" = 'deleted' AND "deleted_at" IS NOT NULL)
    )
);

-- CreateTable
CREATE TABLE "business"."prompt_generation_snapshots" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "prompt_id" TEXT NOT NULL,
    "prompt_title" TEXT NOT NULL,
    "prompt_text" TEXT NOT NULL,
    "prompt_version" INTEGER NOT NULL,
    "category_code" TEXT NOT NULL,
    "tags" JSONB NOT NULL,
    "prompt_sha256" TEXT NOT NULL,
    "parameters" JSONB NOT NULL,
    "parameters_sha256" TEXT NOT NULL,
    "created_by_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "prompt_generation_snapshots_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "prompt_generation_snapshots_workbench_check" CHECK ("workbench" = 'ic'),
    CONSTRAINT "prompt_generation_snapshots_prompt_version_check" CHECK ("prompt_version" >= 1),
    CONSTRAINT "prompt_generation_snapshots_prompt_id_check" CHECK (char_length("prompt_id") BETWEEN 1 AND 128),
    CONSTRAINT "prompt_generation_snapshots_prompt_title_check" CHECK (
        char_length("prompt_title") BETWEEN 1 AND 200
    ),
    CONSTRAINT "prompt_generation_snapshots_prompt_text_check" CHECK (
        char_length("prompt_text") BETWEEN 1 AND 20000
    ),
    CONSTRAINT "prompt_generation_snapshots_category_code_check" CHECK (
        char_length("category_code") BETWEEN 1 AND 64
    ),
    CONSTRAINT "prompt_generation_snapshots_prompt_sha256_check" CHECK (char_length("prompt_sha256") = 64),
    CONSTRAINT "prompt_generation_snapshots_parameters_sha256_check" CHECK (
        char_length("parameters_sha256") = 64
    ),
    CONSTRAINT "prompt_generation_snapshots_created_by_check" CHECK (
        char_length("created_by_user_id") BETWEEN 1 AND 128
    )
);

-- CreateIndex
CREATE UNIQUE INDEX "prompt_categories_scope_code_key"
ON "business"."prompt_categories"("workspace_id", "owner_namespace", "workbench", "code");

-- CreateIndex
CREATE INDEX "prompt_categories_scope_enabled_idx"
ON "business"."prompt_categories"("workspace_id", "owner_namespace", "workbench", "enabled");

-- CreateIndex
CREATE INDEX "prompt_entries_scope_status_category_idx"
ON "business"."prompt_entries"("workspace_id", "owner_namespace", "workbench", "status", "category_code");

-- CreateIndex
CREATE INDEX "prompt_entries_scope_category_external_idx"
ON "business"."prompt_entries"("workspace_id", "owner_namespace", "workbench", "category_code", "external_key");

-- CreateIndex
CREATE INDEX "prompt_generation_snapshots_scope_created_idx"
ON "business"."prompt_generation_snapshots"("workspace_id", "owner_namespace", "workbench", "created_at");

-- CreateIndex
CREATE INDEX "prompt_generation_snapshots_scope_prompt_idx"
ON "business"."prompt_generation_snapshots"("workspace_id", "owner_namespace", "workbench", "prompt_id");

-- Runtime role receives DML only on the tables owned by the canvas module.
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."prompt_categories" TO "canvas_app";
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."prompt_entries" TO "canvas_app";
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."prompt_generation_snapshots" TO "canvas_app";
