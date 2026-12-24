-- CreateTable
CREATE TABLE "business"."business_tasks" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "task_kind" TEXT NOT NULL,
    "operation" TEXT NOT NULL,
    "intent_key" TEXT NOT NULL,
    "created_by_user_id" TEXT NOT NULL,
    "request_digest" TEXT NOT NULL,
    "request_json" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ready',
    "approval_status" TEXT NOT NULL DEFAULT 'not_required',
    "requires_approval" BOOLEAN NOT NULL DEFAULT false,
    "cancel_requested" BOOLEAN NOT NULL DEFAULT false,
    "cancel_state" TEXT,
    "progress" INTEGER NOT NULL DEFAULT 0,
    "submission_unknown" BOOLEAN NOT NULL DEFAULT false,
    "execution_id" TEXT,
    "execution_status" TEXT,
    "usage_id" TEXT,
    "output_json" JSONB,
    "error_json" JSONB,
    "retry_policy" JSONB NOT NULL,
    "local_attempts" INTEGER NOT NULL DEFAULT 0,
    "last_platform_seq" INTEGER NOT NULL DEFAULT 0,
    "authorization_state" TEXT NOT NULL DEFAULT 'active',
    "authorization_expires_at" TIMESTAMP(3) NOT NULL,
    "source_asset_id" TEXT,
    "source_version_id" TEXT NOT NULL,
    "source_sha256" TEXT NOT NULL,
    "source_byte_size" BIGINT NOT NULL,
    "source_object_version" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "terminal_at" TIMESTAMP(3),
    CONSTRAINT "business_tasks_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "business_tasks_status_check" CHECK (
        "status" IN (
            'awaiting_approval', 'ready', 'dispatching', 'awaiting_verification',
            'accepted', 'running', 'succeeded', 'failed', 'cancelled',
            'authorization_blocked', 'rate_limited'
        )
    ),
    CONSTRAINT "business_tasks_approval_status_check" CHECK (
        "approval_status" IN ('not_required', 'pending', 'approved', 'rejected')
    ),
    CONSTRAINT "business_tasks_authorization_state_check" CHECK (
        "authorization_state" IN ('active', 'expired', 'revoked')
    ),
    CONSTRAINT "business_tasks_progress_check" CHECK ("progress" BETWEEN 0 AND 100),
    CONSTRAINT "business_tasks_version_check" CHECK ("version" >= 1),
    CONSTRAINT "business_tasks_attempts_check" CHECK ("local_attempts" >= 0 AND "last_platform_seq" >= 0)
);

-- CreateIndex
CREATE INDEX "business_tasks_workspace_id_owner_namespace_project_id_status_idx"
ON "business"."business_tasks"("workspace_id", "owner_namespace", "project_id", "status");

-- CreateIndex
CREATE INDEX "business_tasks_workspace_id_owner_namespace_project_id_created_at_idx"
ON "business"."business_tasks"("workspace_id", "owner_namespace", "project_id", "created_at");

-- CreateTable
CREATE TABLE "business"."business_task_intents" (
    "id" TEXT NOT NULL,
    "task_id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "operation" TEXT NOT NULL,
    "intent_key" TEXT NOT NULL,
    "request_digest" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "business_task_intents_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "business_task_intents_task_id_key"
ON "business"."business_task_intents"("task_id");

-- CreateIndex
CREATE UNIQUE INDEX "business_task_intents_workspace_id_owner_namespace_workbench_project_id_operation_intent_key_key"
ON "business"."business_task_intents"("workspace_id", "owner_namespace", "workbench", "project_id", "operation", "intent_key");

-- CreateIndex
CREATE INDEX "business_task_intents_workspace_id_owner_namespace_project_id_idx"
ON "business"."business_task_intents"("workspace_id", "owner_namespace", "project_id");

-- CreateTable
CREATE TABLE "business"."business_task_outbox" (
    "id" TEXT NOT NULL,
    "task_id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "operation" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "max_attempts" INTEGER NOT NULL DEFAULT 1,
    "next_attempt_at" TIMESTAMP(3),
    "last_error_code" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "completed_at" TIMESTAMP(3),
    CONSTRAINT "business_task_outbox_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "business_task_outbox_status_check" CHECK (
        "status" IN ('pending', 'sending', 'done', 'blocked')
    ),
    CONSTRAINT "business_task_outbox_attempts_check" CHECK ("attempts" >= 0 AND "max_attempts" >= 1)
);

-- CreateIndex
CREATE INDEX "business_task_outbox_workspace_id_owner_namespace_status_next_attempt_at_idx"
ON "business"."business_task_outbox"("workspace_id", "owner_namespace", "status", "next_attempt_at");

-- CreateIndex
CREATE INDEX "business_task_outbox_task_id_operation_idx"
ON "business"."business_task_outbox"("task_id", "operation");

-- CreateTable
CREATE TABLE "business"."business_task_events" (
    "id" TEXT NOT NULL,
    "task_id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "type" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "business_task_events_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "business_task_events_seq_check" CHECK ("seq" >= 1)
);

-- CreateIndex
CREATE UNIQUE INDEX "business_task_events_task_id_seq_key"
ON "business"."business_task_events"("task_id", "seq");

-- CreateIndex
CREATE INDEX "business_task_events_workspace_id_owner_namespace_task_id_seq_idx"
ON "business"."business_task_events"("workspace_id", "owner_namespace", "task_id", "seq");

-- Runtime role receives DML only on task tables owned by the assets capability.
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."business_tasks" TO "assets_app";
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."business_task_intents" TO "assets_app";
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."business_task_outbox" TO "assets_app";
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."business_task_events" TO "assets_app";
