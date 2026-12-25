-- CreateTable
CREATE TABLE "business"."depth_jobs" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "trigger" TEXT NOT NULL,
    "source_asset_id" TEXT NOT NULL,
    "source_version_id" TEXT NOT NULL,
    "source_sha256" TEXT NOT NULL,
    "source_media_type" TEXT NOT NULL,
    "canvas_id" TEXT,
    "source_node_id" TEXT,
    "canvas_base_version" INTEGER,
    "reference_id" TEXT,
    "idempotency_key" TEXT NOT NULL,
    "request_hash" TEXT NOT NULL,
    "request_json" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "purpose" TEXT NOT NULL,
    "profile_key" TEXT NOT NULL,
    "parameters_json" JSONB NOT NULL,
    "frame_count" INTEGER NOT NULL,
    "frame_interval_ms" INTEGER NOT NULL,
    "segment_frame_limit" INTEGER NOT NULL,
    "segment_overlap_frames" INTEGER NOT NULL,
    "include_motion_track" BOOLEAN NOT NULL DEFAULT true,
    "camera_motion_json" JSONB NOT NULL,
    "invocations_json" JSONB NOT NULL,
    "result_json" JSONB,
    "error_json" JSONB,
    "writeback_json" JSONB,
    "created_by_user_id" TEXT NOT NULL,
    "deadline_at" TIMESTAMP(3) NOT NULL,
    "submitted_at" TIMESTAMP(3),
    "completed_at" TIMESTAMP(3),
    "cancel_requested_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "depth_jobs_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "depth_jobs_workbench_check" CHECK ("workbench" = 'ic'),
    CONSTRAINT "depth_jobs_trigger_check" CHECK ("trigger" IN ('canvas', 'remake')),
    CONSTRAINT "depth_jobs_status_check" CHECK ("status" IN ('pending', 'succeeded', 'failed', 'cancelled', 'timed_out')),
    CONSTRAINT "depth_jobs_sha256_check" CHECK ("source_sha256" ~ '^[0-9a-f]{64}$' AND "request_hash" ~ '^[0-9a-f]{64}$'),
    CONSTRAINT "depth_jobs_key_check" CHECK ("idempotency_key" ~ '^[A-Za-z0-9._:-]{1,128}$'),
    CONSTRAINT "depth_jobs_frame_check" CHECK (
        "frame_count" >= 1 AND "frame_count" <= 5400
        AND "frame_interval_ms" >= 1 AND "frame_interval_ms" <= 60000
        AND "segment_frame_limit" >= 2 AND "segment_frame_limit" <= 1000
        AND "segment_overlap_frames" >= 0 AND "segment_overlap_frames" < "segment_frame_limit"
    ),
    CONSTRAINT "depth_jobs_target_check" CHECK (
        ("trigger" = 'canvas' AND "canvas_id" IS NOT NULL AND "source_node_id" IS NOT NULL AND "canvas_base_version" IS NOT NULL AND "reference_id" IS NULL)
        OR ("trigger" = 'remake' AND "reference_id" IS NOT NULL AND "canvas_id" IS NULL AND "source_node_id" IS NULL AND "canvas_base_version" IS NULL)
    ),
    CONSTRAINT "depth_jobs_result_check" CHECK (
        ("status" = 'succeeded' AND "result_json" IS NOT NULL AND "error_json" IS NULL)
        OR ("status" IN ('failed', 'cancelled', 'timed_out') AND "result_json" IS NULL AND "error_json" IS NOT NULL)
        OR ("status" = 'pending' AND "result_json" IS NULL AND "error_json" IS NULL)
    )
);

-- CreateIndex
CREATE UNIQUE INDEX "depth_jobs_idempotency_key"
ON "business"."depth_jobs"("workspace_id", "owner_namespace", "project_id", "idempotency_key");

-- CreateIndex
CREATE INDEX "depth_jobs_scope_idx"
ON "business"."depth_jobs"("workspace_id", "owner_namespace", "project_id", "created_at");

-- CreateIndex
CREATE INDEX "depth_jobs_scope_status_idx"
ON "business"."depth_jobs"("workspace_id", "owner_namespace", "project_id", "status");

-- CreateTable
CREATE TABLE "business"."depth_artifacts" (
    "id" TEXT NOT NULL,
    "job_id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "content_type" TEXT NOT NULL,
    "bytes" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "frame_count" INTEGER NOT NULL,
    "frame_interval_ms" INTEGER NOT NULL,
    "width" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "data" BYTEA NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "depth_artifacts_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "depth_artifacts_kind_check" CHECK ("kind" = 'depth_video' AND "content_type" = 'video/x-msvideo'),
    CONSTRAINT "depth_artifacts_receipt_check" CHECK (
        "bytes" > 0 AND "bytes" <= 67108864
        AND "sha256" ~ '^[0-9a-f]{64}$'
        AND "frame_count" >= 1 AND "frame_interval_ms" >= 1
        AND "width" >= 2 AND "height" >= 2
    )
);

-- CreateIndex
CREATE UNIQUE INDEX "depth_artifacts_job_kind_key"
ON "business"."depth_artifacts"("job_id", "kind");

-- CreateIndex
CREATE INDEX "depth_artifacts_scope_idx"
ON "business"."depth_artifacts"("workspace_id", "owner_namespace", "project_id", "job_id");

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."depth_jobs" TO "canvas_app";
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."depth_artifacts" TO "canvas_app";
