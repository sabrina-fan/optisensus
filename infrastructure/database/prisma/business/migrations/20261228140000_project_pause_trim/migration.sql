-- CreateTable
CREATE TABLE "business"."project_pause_trim_analyses" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "source_asset_id" TEXT NOT NULL,
    "source_version_id" TEXT NOT NULL,
    "source_duration_ms" INTEGER NOT NULL,
    "speech_analysis_id" TEXT NOT NULL,
    "options_json" JSONB NOT NULL,
    "evidence_json" JSONB NOT NULL,
    "cut_points_json" JSONB NOT NULL,
    "created_by_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "project_pause_trim_analyses_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "project_pause_trim_analyses_workbench_check" CHECK ("workbench" = 'cy'),
    CONSTRAINT "project_pause_trim_analyses_duration_check" CHECK ("source_duration_ms" >= 0),
    CONSTRAINT "project_pause_trim_analyses_creator_check" CHECK (char_length("created_by_user_id") BETWEEN 1 AND 128)
);

-- CreateIndex
CREATE INDEX "project_pause_trim_analyses_scope_created_idx"
ON "business"."project_pause_trim_analyses"("workspace_id", "owner_namespace", "workbench", "project_id", "created_at");

-- Runtime role receives DML only on the tables owned by the project module.
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."project_pause_trim_analyses" TO "project_app";
