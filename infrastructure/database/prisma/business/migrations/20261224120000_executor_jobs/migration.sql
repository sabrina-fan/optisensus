-- CreateTable
CREATE TABLE "business"."executor_jobs" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "queue" TEXT NOT NULL,
    "heavy" BOOLEAN NOT NULL DEFAULT false,
    "status" TEXT NOT NULL DEFAULT 'queued',
    "cpu_cores" INTEGER NOT NULL,
    "memory_bytes" BIGINT NOT NULL,
    "temp_disk_bytes" BIGINT NOT NULL,
    "gpu_slots" INTEGER NOT NULL DEFAULT 0,
    "gpu_memory_bytes" BIGINT NOT NULL DEFAULT 0,
    "reserved_cpu_cores" INTEGER NOT NULL DEFAULT 0,
    "reserved_memory_bytes" BIGINT NOT NULL DEFAULT 0,
    "reserved_temp_disk_bytes" BIGINT NOT NULL DEFAULT 0,
    "reserved_gpu_slots" INTEGER NOT NULL DEFAULT 0,
    "reserved_gpu_memory_bytes" BIGINT NOT NULL DEFAULT 0,
    "queue_seq" BIGINT NOT NULL,
    "created_by_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "started_at" TIMESTAMP(3),
    "terminal_at" TIMESTAMP(3),
    "error_code" TEXT,
    CONSTRAINT "executor_jobs_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "executor_jobs_queue_check" CHECK ("queue" IN ('render', 'browser', 'model')),
    CONSTRAINT "executor_jobs_status_check" CHECK (
        "status" IN ('queued', 'running', 'succeeded', 'failed', 'cancelled')
    ),
    CONSTRAINT "executor_jobs_resources_check" CHECK (
        "cpu_cores" >= 1 AND "memory_bytes" > 0 AND "temp_disk_bytes" > 0 AND
        "gpu_slots" >= 0 AND "gpu_memory_bytes" >= 0 AND
        ("gpu_memory_bytes" = 0 OR "gpu_slots" >= 1)
    ),
    CONSTRAINT "executor_jobs_reserved_check" CHECK (
        "reserved_cpu_cores" >= 0 AND "reserved_memory_bytes" >= 0 AND
        "reserved_temp_disk_bytes" >= 0 AND "reserved_gpu_slots" >= 0 AND
        "reserved_gpu_memory_bytes" >= 0
    ),
    CONSTRAINT "executor_jobs_queue_seq_check" CHECK ("queue_seq" >= 1)
);

-- CreateIndex
CREATE UNIQUE INDEX "executor_jobs_queue_seq_key" ON "business"."executor_jobs"("queue_seq");

-- CreateIndex
CREATE INDEX "executor_jobs_scope_queue_status_seq_idx"
ON "business"."executor_jobs"(
    "workspace_id", "owner_namespace", "workbench", "project_id", "queue", "status", "queue_seq"
);

-- CreateIndex
CREATE INDEX "executor_jobs_scope_status_idx"
ON "business"."executor_jobs"("workspace_id", "owner_namespace", "workbench", "project_id", "status");

-- Grant DML to the owning runtime role
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."executor_jobs" TO "assets_app";
